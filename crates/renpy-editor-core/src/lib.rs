pub mod graph;
pub mod model;
pub mod parser;
pub mod project;
pub mod scene_state;

pub use graph::build_flow_graph;
pub use model::*;
pub use parser::{apply_edit_patch, delete_lines, format_block, insert_lines_after, move_block, parse_script, patch_block};
pub use project::{derive_image_spec, read_text_lossy, resolve_game_dir, resolve_image_asset, scan_project};
pub use scene_state::evaluate_scene_state;

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn test_lossless_patch_preserves_comments_python_and_crlf() {
        let src = "# header comment\r\ndefine e = Character(\"에일린\", color=\"#a5b4fc\")\r\nlabel start:\r\n    $ score = 1\r\n    e \"안녕 \\\"세상\\\"!\"\r\n    # trailing note\r\n";
        let blocks = parse_script(src);
        let dlg = blocks
            .iter()
            .find(|b| matches!(b.kind, BlockKind::Dialogue { .. }))
            .expect("dialogue block missing");
        assert_eq!(dlg.start_line, 5);

        let updated = apply_edit_patch(
            src,
            &BlockEditPatch::ReplaceKind {
                start_line: dlg.start_line,
                end_line: dlg.end_line,
                indent: dlg.indent,
                kind: BlockKind::Dialogue {
                    speaker: Some("e".into()),
                    attrs: vec![],
                    text: "반가워요!".into(),
                    transition: None,
                },
            },
        )
        .unwrap();

        assert!(updated.contains("\r\n"));
        assert!(updated.contains("# header comment\r\n"));
        assert!(updated.contains("    $ score = 1\r\n"));
        assert!(updated.contains("    e \"반가워요!\"\r\n"));
        assert!(updated.contains("    # trailing note\r\n"));
    }

    #[test]
    fn test_menu_choice_parsing_and_targets() {
        let src = r#"
label start:
    menu:
        "옥상으로 간다":
            $ affinity += 1
            jump rooftop
        "교실에 남는다" if visited:
            call hint
            jump stay
"#;
        let blocks = parse_script(src);
        let menu = blocks
            .iter()
            .find(|b| matches!(b.kind, BlockKind::Menu { .. }))
            .expect("menu missing");
        if let BlockKind::Menu { choices, .. } = &menu.kind {
            assert_eq!(choices.len(), 2);
            assert_eq!(choices[0].text, "옥상으로 간다");
            assert_eq!(choices[0].jump_target.as_deref(), Some("rooftop"));
            assert_eq!(choices[1].condition.as_deref(), Some("visited"));
            assert_eq!(choices[1].call_target.as_deref(), Some("hint"));
            assert_eq!(choices[1].jump_target.as_deref(), Some("stay"));
        }
    }

    #[test]
    fn test_image_spec_derivation_and_scene_replay() {
        let (spec, tag, attrs) = derive_image_spec("images/bg/classroom_evening.png");
        assert_eq!(spec, "bg classroom evening");
        assert_eq!(tag, "bg");
        assert_eq!(attrs, vec!["classroom", "evening"]);

        let sample_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../sample-project");
        let index = scan_project(&sample_root).expect("scan sample project");
        assert!(index.images.len() >= 8);
        assert!(index.audio.len() >= 3);
        assert!(index.characters.iter().any(|c| c.var_name == "e"));

        let script = read_text_lossy(std::path::Path::new(&index.game_path).join("script.rpy").as_path()).unwrap();
        let blocks = parse_script(&script);
        let first_eileen_line = blocks
            .iter()
            .find(|b| matches!(&b.kind, BlockKind::Dialogue { speaker: Some(s), .. } if s == "e"))
            .unwrap()
            .start_line;
        let state = evaluate_scene_state(&index, &script, first_eileen_line);
        assert_eq!(state.active_label.as_deref(), Some("start"));
        assert_eq!(state.background_spec.as_deref(), Some("bg classroom"));
        assert!(state.background_rel_path.is_some());
        assert_eq!(state.speaker_name.as_deref(), Some("에일린"));
        assert_eq!(state.bgm_file.as_deref(), Some("audio/bgm_morning.wav"));
        assert!(state.characters.iter().any(|c| c.tag == "eileen" && c.speaking));

        let graph = build_flow_graph(&index);
        assert!(graph.nodes.iter().any(|n| n.label_name == "start" && n.is_entry));
        assert!(graph.nodes.iter().any(|n| n.label_name == "rooftop_scene"));
        assert!(graph.edges.iter().any(|e| e.kind == "menu" && !e.broken));
        assert!(graph.warnings.is_empty(), "unexpected warnings: {:?}", graph.warnings);
    }

    #[test]
    fn test_graph_detects_broken_jump_and_orphan() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_editor_graph_{nanos}"));
        let game = dir.join("game");
        fs::create_dir_all(&game).unwrap();
        fs::write(
            game.join("script.rpy"),
            "label start:\n    jump does_not_exist\nlabel lonely:\n    \"hi\"\n",
        )
        .unwrap();

        let index = scan_project(&dir).unwrap();
        let graph = build_flow_graph(&index);
        assert!(graph.nodes.iter().any(|n| n.missing && n.label_name == "does_not_exist"));
        assert!(graph.warnings.iter().any(|w| w.kind == "broken_jump"));
        assert!(graph.warnings.iter().any(|w| w.kind == "orphan_label"));
        let _ = fs::remove_dir_all(&dir);
    }
}
