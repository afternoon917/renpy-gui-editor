use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::model::{BlockKind, FlowEdge, FlowGraph, FlowNode, GraphWarning, ProjectIndex};
use crate::parser::{extract_call_target, parse_script, strip_inline_comment};
use crate::project::read_text_lossy;

fn strip_renpy_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '{' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '}') {
                i += rel_end + 2;
                continue;
            }
            // Unclosed '{': preserve literal text matching TS behavior.
            out.extend(&chars[i..]);
            break;
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn normalize_flow_target(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() || t.starts_with("expression ") {
        return None;
    }
    let head = t.split_whitespace().next().unwrap_or("");
    let cleaned = head.split('(').next().unwrap_or(head).trim();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned.to_string())
    }
}

/// Every jump/call target in a choice body, nested if/menu blocks included.
fn collect_branch_targets<'a>(body_lines: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in body_lines {
        let code = strip_inline_comment(line.trim()).trim();
        let raw = match code.strip_prefix("jump ") {
            Some(t) => Some(t.to_string()),
            None => code.strip_prefix("call ").and_then(extract_call_target),
        };
        if let Some(target) = raw.as_deref().and_then(normalize_flow_target) {
            if !out.contains(&target) {
                out.push(target);
            }
        }
    }
    out
}

fn clean_preview_text(raw: &str, max_chars: usize) -> String {
    let stripped = strip_renpy_tags(raw);
    let normalized: String = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = normalized.chars();
    let collected: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{}…", collected.trim_end())
    } else {
        collected
    }
}

pub fn build_flow_graph(index: &ProjectIndex) -> FlowGraph {
    let game_dir = Path::new(&index.game_path);
    let mut nodes: Vec<FlowNode> = Vec::new();
    let mut label_to_id: HashMap<String, String> = HashMap::new();
    let mut used_node_ids: HashSet<String> = HashSet::new();
    let mut last_dialogue: HashMap<usize, String> = HashMap::new();
    let mut pending_edges: Vec<(String, String, String, Option<String>, String, usize)> = Vec::new();
    let mut ending_edges: Vec<(String, String, usize)> = Vec::new();
    let mut ending_ids: HashSet<String> = HashSet::new();

    for script in &index.scripts {
        if script.rel_path.starts_with("tl/") {
            continue;
        }
        let full_path = game_dir.join(&script.rel_path);
        let Ok(content) = read_text_lossy(&full_path) else {
            continue;
        };
        let blocks = parse_script(&content);
        let mut current_node_idx: Option<usize> = None;

        for b in blocks {
            match b.kind {
                BlockKind::Label { name } => {
                    let base_id = format!("label:{name}");
                    let id = if used_node_ids.insert(base_id.clone()) {
                        base_id
                    } else {
                        let disamb = format!("label:{name}@{}:L{}", script.rel_path, b.start_line);
                        used_node_ids.insert(disamb.clone());
                        disamb
                    };
                    label_to_id.entry(name.clone()).or_insert_with(|| id.clone());
                    let node_idx = nodes.len();
                    nodes.push(FlowNode {
                        id,
                        label_name: name.clone(),
                        file: script.rel_path.clone(),
                        line: b.start_line,
                        dialogue_count: 0,
                        preview_text: String::new(),
                        has_menu: false,
                        is_entry: name == "start",
                        missing: false,
                        is_ending: false,
                    });
                    current_node_idx = Some(node_idx);
                }
                BlockKind::Dialogue { text, .. } => {
                    if let Some(idx) = current_node_idx {
                        nodes[idx].dialogue_count += 1;
                        let cleaned = clean_preview_text(&text, 240);
                        if !cleaned.is_empty() {
                            if nodes[idx].preview_text.is_empty() {
                                nodes[idx].preview_text = cleaned.clone();
                            }
                            last_dialogue.insert(idx, cleaned);
                        }
                    }
                }
                BlockKind::Jump { target } => {
                    if let (Some(idx), Some(norm_target)) = (current_node_idx, normalize_flow_target(&target)) {
                        pending_edges.push((
                            nodes[idx].id.clone(),
                            norm_target,
                            "jump".to_string(),
                            None,
                            script.rel_path.clone(),
                            b.start_line,
                        ));
                    }
                }
                BlockKind::Call { target } => {
                    if let (Some(idx), Some(norm_target)) = (current_node_idx, normalize_flow_target(&target)) {
                        pending_edges.push((
                            nodes[idx].id.clone(),
                            norm_target,
                            "call".to_string(),
                            None,
                            script.rel_path.clone(),
                            b.start_line,
                        ));
                    }
                }
                BlockKind::Return => {
                    if let Some(idx) = current_node_idx {
                        let end_id = format!("end:{}:{}:L{}", script.rel_path, nodes[idx].label_name, b.start_line);
                        if ending_ids.insert(end_id.clone()) {
                            let src_id = nodes[idx].id.clone();
                            let preview = last_dialogue
                                .get(&idx)
                                .cloned()
                                .unwrap_or_else(|| "분기 종료 (return)".to_string());
                            nodes.push(FlowNode {
                                id: end_id.clone(),
                                label_name: "END".to_string(),
                                file: script.rel_path.clone(),
                                line: b.start_line,
                                dialogue_count: 0,
                                preview_text: preview,
                                has_menu: false,
                                is_entry: false,
                                missing: false,
                                is_ending: true,
                            });
                            ending_edges.push((src_id, end_id, b.start_line));
                        }
                    }
                }
                BlockKind::Menu { choices, .. } => {
                    if let Some(idx) = current_node_idx {
                        nodes[idx].has_menu = true;
                        for ch in choices {
                            let body = b
                                .raw_text
                                .split('\n')
                                .take(ch.end_line + 1 - b.start_line)
                                .skip(ch.start_line + 1 - b.start_line);
                            for target in collect_branch_targets(body) {
                                pending_edges.push((
                                    nodes[idx].id.clone(),
                                    target,
                                    "menu".to_string(),
                                    Some(ch.text.clone()),
                                    script.rel_path.clone(),
                                    ch.start_line,
                                ));
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }

    let mut edges: Vec<FlowEdge> = Vec::new();
    let mut warnings: Vec<GraphWarning> = Vec::new();
    let mut missing_nodes: HashSet<String> = HashSet::new();
    let mut incoming: HashSet<String> = HashSet::new();

    for (edge_idx, (src, target_name, kind, label, file, line)) in
        pending_edges.into_iter().enumerate()
    {
        if let Some(target_id) = label_to_id.get(&target_name) {
            incoming.insert(target_id.clone());
            edges.push(FlowEdge {
                id: format!("e:{edge_idx}:{src}->{target_id}"),
                source: src,
                target: target_id.clone(),
                kind,
                label,
                line,
                broken: false,
            });
        } else {
            let missing_id = format!("missing:{target_name}");
            if missing_nodes.insert(missing_id.clone()) {
                nodes.push(FlowNode {
                    id: missing_id.clone(),
                    label_name: target_name.clone(),
                    file: file.clone(),
                    line,
                    dialogue_count: 0,
                    preview_text: "정의되지 않은 라벨".to_string(),
                    has_menu: false,
                    is_entry: false,
                    missing: true,
                    is_ending: false,
                });
            }
            warnings.push(GraphWarning {
                kind: "broken_jump".to_string(),
                message: format!("정의되지 않은 라벨 '{target_name}'로 이동합니다."),
                file,
                line,
            });
            edges.push(FlowEdge {
                id: format!("e:{edge_idx}:{src}->{missing_id}"),
                source: src,
                target: missing_id,
                kind,
                label,
                line,
                broken: true,
            });
        }
    }

    for (end_idx, (src, end_id, line)) in ending_edges.into_iter().enumerate() {
        incoming.insert(end_id.clone());
        edges.push(FlowEdge {
            id: format!("e:end:{end_idx}:{src}->{end_id}"),
            source: src,
            target: end_id,
            kind: "return".to_string(),
            label: None,
            line,
            broken: false,
        });
    }

    for n in &nodes {
        if n.missing || n.is_ending || n.is_entry || n.label_name == "splashscreen" || n.label_name == "after_load" {
            continue;
        }
        if !incoming.contains(&n.id) {
            warnings.push(GraphWarning {
                kind: "orphan_label".to_string(),
                message: format!("어디서도 연결되지 않은 라벨 '{}'입니다.", n.label_name),
                file: n.file.clone(),
                line: n.line,
            });
        }
    }

    FlowGraph {
        nodes,
        edges,
        warnings,
    }
}
