use crate::model::{BlockKind, MenuOptionState, ProjectIndex, SceneState, StageCharacter};
use crate::parser::parse_script;
use crate::project::{normalize_spec, resolve_image_asset};

fn infer_position(raw_pos: Option<&str>) -> String {
    let Some(p) = raw_pos else {
        return "center".to_string();
    };
    let lower = p.to_lowercase();
    if lower.contains("left") {
        "left".to_string()
    } else if lower.contains("right") {
        "right".to_string()
    } else if lower.contains("truecenter") {
        "truecenter".to_string()
    } else {
        "center".to_string()
    }
}

fn apply_speaker_highlight(
    index: &ProjectIndex,
    state: &mut SceneState,
    speaker: Option<&str>,
    attrs: &[String],
) {
    if speaker == Some("extend") {
        return;
    }
    for ch in &mut state.characters {
        ch.speaking = false;
    }
    state.speaker_var = speaker.map(|s| s.to_string());

    if let Some(sp) = speaker {
        if let Some(def) = index.characters.iter().find(|c| c.var_name == sp) {
            state.speaker_name = Some(def.display_name.clone());
            state.speaker_color = def.color.clone();
            // Match explicit image_tag first, then fall back to normalized display_name (e.g. "Sylvie" -> "sylvie").
            let tag_key = def
                .image_tag
                .as_deref()
                .map(normalize_spec)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| normalize_spec(&def.display_name));
            if !tag_key.is_empty() {
                if let Some(stage_ch) = state.characters.iter_mut().find(|c| c.tag == tag_key) {
                    stage_ch.speaking = true;
                    if !attrs.is_empty() {
                        let updated_spec = format!("{} {}", tag_key, attrs.join(" "));
                        if let Some(img) = resolve_image_asset(index, &updated_spec) {
                            stage_ch.spec = updated_spec;
                            stage_ch.attrs = attrs.to_vec();
                            stage_ch.image_path = Some(img.abs_path.clone());
                            stage_ch.image_rel_path = Some(img.rel_path.clone());
                        }
                    }
                }
            }
        } else {
            state.speaker_name = Some(sp.to_string());
            state.speaker_color = None;
        }
    } else {
        state.speaker_name = None;
        state.speaker_color = None;
    }
}

pub fn evaluate_scene_state(index: &ProjectIndex, source: &str, cursor_line: usize) -> SceneState {
    let blocks = parse_script(source);
    let mut state = SceneState {
        cursor_line,
        ..Default::default()
    };

    // Start replaying from the enclosing label at or before cursor_line.
    let mut start_idx = 0usize;
    for (idx, b) in blocks.iter().enumerate() {
        if b.start_line > cursor_line {
            break;
        }
        if matches!(b.kind, BlockKind::Label { .. }) {
            start_idx = idx;
        }
    }

    // Carry forward active background and BGM declared before the enclosing label
    // (real Ren'Py scripts like the_question continue seamlessly after jump into `rightaway`).
    let mut carried_bgm: Option<(String, usize)> = None;
    let mut carried_bg: Option<(String, Option<String>, Option<String>, usize)> = None;
    for b in &blocks[..start_idx] {
        match &b.kind {
            BlockKind::Audio {
                action,
                channel,
                file,
                ..
            } if channel == "music" => {
                if action == "stop" {
                    carried_bgm = None;
                } else if let Some(f) = file {
                    carried_bgm = Some((f.clone(), b.start_line));
                }
            }
            BlockKind::Scene { image_spec, .. } => {
                let norm = normalize_spec(image_spec);
                if norm == "black" || norm == "white" {
                    carried_bg = Some((image_spec.clone(), None, None, b.start_line));
                } else if let Some(img) = resolve_image_asset(index, image_spec) {
                    carried_bg = Some((
                        image_spec.clone(),
                        Some(img.abs_path.clone()),
                        Some(img.rel_path.clone()),
                        b.start_line,
                    ));
                } else {
                    carried_bg = Some((image_spec.clone(), None, None, b.start_line));
                }
            }
            _ => {}
        }
    }
    if let Some((f, ln)) = carried_bgm {
        state.bgm_file = Some(f);
        state.bgm_line = Some(ln);
    }
    if let Some((spec, path, rel, ln)) = carried_bg {
        state.background_spec = Some(spec);
        state.background_path = path;
        state.background_rel_path = rel;
        state.background_line = Some(ln);
    }

    for b in &blocks[start_idx..] {
        if b.start_line > cursor_line {
            break;
        }
        match &b.kind {
            BlockKind::Label { name } => {
                state.active_label = Some(name.clone());
            }
            BlockKind::Scene {
                image_spec,
                transition,
            } => {
                state.characters.clear();
                state.dialogue_text = None;
                state.speaker_var = None;
                state.speaker_name = None;
                state.speaker_color = None;
                state.active_menu_choices.clear();
                let norm = normalize_spec(image_spec);
                state.background_spec = Some(image_spec.clone());
                state.background_line = Some(b.start_line);
                if norm == "black" || norm == "white" {
                    state.background_path = None;
                    state.background_rel_path = None;
                } else if let Some(img) = resolve_image_asset(index, image_spec) {
                    state.background_path = Some(img.abs_path.clone());
                    state.background_rel_path = Some(img.rel_path.clone());
                } else {
                    state.background_path = None;
                    state.background_rel_path = None;
                }
                if b.start_line <= cursor_line && cursor_line <= b.end_line {
                    state.transition = transition.clone();
                }
            }
            BlockKind::Show {
                image_spec,
                position,
                transition,
            } => {
                let norm = normalize_spec(image_spec);
                let mut tokens = norm.split_whitespace();
                let pos = infer_position(position.as_deref());
                let resolved = resolve_image_asset(index, image_spec);
                let (tag, attrs) = if image_spec.starts_with("expression ") {
                    let tag = resolved
                        .map(|i| {
                            if !i.tag.is_empty() {
                                i.tag.clone()
                            } else {
                                i.rel_path.clone()
                            }
                        })
                        .unwrap_or_else(|| norm.clone());
                    let attrs = resolved.map(|i| i.attrs.clone()).unwrap_or_default();
                    (tag, attrs)
                } else {
                    (
                        tokens.next().unwrap_or("").to_string(),
                        tokens.map(|s| s.to_string()).collect(),
                    )
                };

                if let Some(existing) = state.characters.iter_mut().find(|c| c.tag == tag) {
                    existing.spec = image_spec.clone();
                    existing.attrs = attrs;
                    if position.is_some() {
                        existing.position = pos;
                    }
                    existing.image_path = resolved.map(|i| i.abs_path.clone());
                    existing.image_rel_path = resolved.map(|i| i.rel_path.clone());
                    existing.source_line = b.start_line;
                } else if !tag.is_empty() {
                    state.characters.push(StageCharacter {
                        tag,
                        spec: image_spec.clone(),
                        attrs,
                        position: pos,
                        image_path: resolved.map(|i| i.abs_path.clone()),
                        image_rel_path: resolved.map(|i| i.rel_path.clone()),
                        speaking: false,
                        source_line: b.start_line,
                    });
                }
                if b.start_line <= cursor_line && cursor_line <= b.end_line {
                    state.transition = transition.clone();
                }
            }
            BlockKind::Hide { tag, transition } => {
                let tag_key = normalize_spec(tag)
                    .split_whitespace()
                    .next()
                    .unwrap_or("")
                    .to_string();
                state.characters.retain(|c| c.tag != tag_key);
                if b.start_line <= cursor_line && cursor_line <= b.end_line {
                    state.transition = transition.clone();
                }
            }
            BlockKind::Transition { effect } => {
                if b.start_line == cursor_line {
                    state.transition = Some(effect.clone());
                }
            }
            BlockKind::Audio {
                action,
                channel,
                file,
                ..
            } => {
                if channel == "music" {
                    if action == "stop" {
                        state.bgm_file = None;
                        state.bgm_line = None;
                    } else if let Some(f) = file {
                        state.bgm_file = Some(f.clone());
                        state.bgm_line = Some(b.start_line);
                    }
                } else if channel == "sound" && b.start_line == cursor_line {
                    state.last_sfx = file.clone();
                }
            }
            BlockKind::Dialogue {
                speaker,
                attrs,
                text,
                transition,
            } => {
                state.active_menu_choices.clear();
                state.dialogue_text = Some(text.clone());
                if b.start_line == cursor_line {
                    state.transition = transition.clone();
                }
                apply_speaker_highlight(index, &mut state, speaker.as_deref(), attrs);
            }
            BlockKind::Menu {
                caption,
                caption_speaker,
                choices,
            } => {
                if cursor_line >= b.start_line && cursor_line <= b.end_line {
                    if let Some(cap) = caption {
                        state.dialogue_text = Some(cap.clone());
                        apply_speaker_highlight(index, &mut state, caption_speaker.as_deref(), &[]);
                    }
                    state.active_menu_choices = choices
                        .iter()
                        .map(|c| MenuOptionState {
                            text: c.text.clone(),
                            condition: c.condition.clone(),
                            start_line: c.start_line,
                            jump_target: c.jump_target.clone(),
                            call_target: c.call_target.clone(),
                        })
                        .collect();
                } else {
                    state.active_menu_choices.clear();
                }
            }
            _ => {}
        }
    }

    state
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ImageAsset;

    #[test]
    fn show_expression_uses_resolved_sprite_tags() {
        let index = ProjectIndex {
            root_path: String::new(),
            game_path: String::new(),
            name: "test".to_string(),
            scripts: Vec::new(),
            characters: Vec::new(),
            audio: Vec::new(),
            asset_folders: Vec::new(),
            images: vec![
                ImageAsset {
                    rel_path: "images/sylvie_edit.png".to_string(),
                    abs_path: "/game/images/sylvie_edit.png".to_string(),
                    spec: "sylvie edit".to_string(),
                    tag: "sylvie".to_string(),
                    attrs: vec!["edit".to_string()],
                    explicit_def: false,
                    is_gui: false,
                },
                ImageAsset {
                    rel_path: "images/eileen_edit.png".to_string(),
                    abs_path: "/game/images/eileen_edit.png".to_string(),
                    spec: "eileen edit".to_string(),
                    tag: "eileen".to_string(),
                    attrs: vec!["edit".to_string()],
                    explicit_def: false,
                    is_gui: false,
                },
            ],
        };
        let src = r#"label start:
    show expression "images/sylvie_edit.png" at left
    show expression "images/eileen_edit.png" at right
"#;
        let state = evaluate_scene_state(&index, src, 3);
        let tags: Vec<&str> = state.characters.iter().map(|c| c.tag.as_str()).collect();
        assert_eq!(tags, vec!["sylvie", "eileen"]);
    }
}
