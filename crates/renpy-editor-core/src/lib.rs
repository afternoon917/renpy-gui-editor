pub mod graph;
pub mod model;
pub mod parser;
pub mod project;
pub mod project_ops;
pub mod scene_state;

pub use graph::build_flow_graph;
pub use model::*;
pub use parser::{apply_edit_patch, delete_lines, format_block, insert_lines_after, move_block, parse_script, patch_block};
pub use project::{
    derive_image_spec, read_text_lossy, resolve_game_dir, resolve_image_asset, sanitize_rel_path,
    scan_project, strip_windows_verbatim_prefix, unique_dest_path,
};
pub use project_ops::*;
pub use scene_state::evaluate_scene_state;

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn test_lossless_patch_preserves_comments_python_and_crlf() {
        let src = "# header comment\r\ndefine s = Character(\"Sylvie\", color=\"#c8ffc8\")\r\nlabel start:\r\n    $ score = 1\r\n    s \"안녕 \\\"세상\\\"!\"\r\n    # trailing note\r\n";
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
                    speaker: Some("s".into()),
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
        assert!(updated.contains("    s \"반가워요!\"\r\n"));
        assert!(updated.contains("    # trailing note\r\n"));
    }

    #[test]
    fn test_menu_choice_parsing_and_targets() {
        let src = r#"
label start:
    menu:
        s "Which way?"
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
        if let BlockKind::Menu {
            caption,
            caption_speaker,
            choices,
        } = &menu.kind
        {
            assert_eq!(caption.as_deref(), Some("Which way?"));
            assert_eq!(caption_speaker.as_deref(), Some("s"));
            assert_eq!(choices.len(), 2);
            assert_eq!(choices[0].text, "옥상으로 간다");
            assert_eq!(choices[0].jump_target.as_deref(), Some("rooftop"));
            assert_eq!(choices[1].condition.as_deref(), Some("visited"));
            assert_eq!(choices[1].call_target.as_deref(), Some("hint"));
            assert_eq!(choices[1].jump_target.as_deref(), Some("stay"));
        }
    }

    #[test]
    fn test_official_the_question_sample_project() {
        let sample_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../sample-project");
        let index = scan_project(&sample_root).expect("scan official the_question");
        let game_images: Vec<_> = index.images.iter().filter(|i| !i.is_gui).collect();
        assert_eq!(game_images.len(), 12);
        assert!(game_images.iter().any(|i| i.spec == "bg lecturehall"));
        assert!(game_images.iter().any(|i| i.spec == "sylvie green normal"));
        assert!(index.audio.iter().any(|a| a.rel_path == "illurock.opus"));
        assert!(index.characters.iter().any(|c| c.var_name == "s" && c.display_name == "Sylvie"));
        assert!(index.characters.iter().any(|c| c.var_name == "m" && c.display_name == "Me"));

        let script = read_text_lossy(std::path::Path::new(&index.game_path).join("script.rpy").as_path()).unwrap();
        let blocks = parse_script(&script);
        // Standalone `with fade` on line 16 should parse as Transition.
        assert!(blocks.iter().any(|b| b.start_line == 16 && matches!(&b.kind, BlockKind::Transition { effect } if effect == "fade")));

        // Menu caption spoken by Sylvie at line 99.
        let menu_99 = blocks
            .iter()
            .find(|b| b.start_line <= 99 && 99 <= b.end_line && matches!(b.kind, BlockKind::Menu { .. }))
            .expect("second menu block missing");
        if let BlockKind::Menu {
            caption,
            caption_speaker,
            ..
        } = &menu_99.kind
        {
            assert_eq!(caption_speaker.as_deref(), Some("s"));
            assert_eq!(caption.as_deref(), Some("Sure, but what's a \"visual novel?\""));
        }

        // Sylvie speaking at line 57 highlights sprite via display_name fallback.
        let state = evaluate_scene_state(&index, &script, 57);
        assert_eq!(state.active_label.as_deref(), Some("rightaway"));
        assert_eq!(state.background_spec.as_deref(), Some("bg uni"));
        assert!(state.background_line.is_some());
        assert_eq!(state.speaker_name.as_deref(), Some("Sylvie"));
        assert_eq!(state.bgm_file.as_deref(), Some("illurock.opus"));
        assert!(state.characters.iter().any(|c| c.tag == "sylvie" && c.speaking && c.source_line > 0));

        let graph = build_flow_graph(&index);
        for lbl in ["start", "rightaway", "later", "game", "book", "marry"] {
            assert!(graph.nodes.iter().any(|n| n.label_name == lbl), "missing node {lbl}");
        }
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

    #[test]
    fn test_strip_windows_verbatim_prefix() {
        use std::path::Path;
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\C:\Users\test\sample-project")),
            Path::new(r"C:\Users\test\sample-project")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\UNC\server\share\game")),
            Path::new(r"\\server\share\game")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"C:\Users\test\sample-project")),
            Path::new(r"C:\Users\test\sample-project")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new("/home/user/game")),
            Path::new("/home/user/game")
        );
    }

    #[test]
    fn test_sanitize_rel_path_and_unique_dest() {
        assert_eq!(sanitize_rel_path("chapter2.rpy").unwrap(), "chapter2.rpy");
        assert_eq!(
            sanitize_rel_path(r"./tl\korean\chapter2.rpy").unwrap(),
            "tl/korean/chapter2.rpy"
        );
        assert!(sanitize_rel_path("").is_err());
        assert!(sanitize_rel_path("../evil.rpy").is_err());
        assert!(sanitize_rel_path("tl/../../evil.rpy").is_err());
        assert!(sanitize_rel_path("bad:name.rpy").is_err());
        assert!(sanitize_rel_path("bad*name?.rpy").is_err());

        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_editor_uniq_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        let p0 = unique_dest_path(&dir, "hero.png");
        assert_eq!(p0.file_name().unwrap(), "hero.png");
        fs::write(&p0, b"a").unwrap();
        let p1 = unique_dest_path(&dir, "hero.png");
        assert_eq!(p1.file_name().unwrap(), "hero_1.png");
        fs::write(&p1, b"b").unwrap();
        let p2 = unique_dest_path(&dir, "hero.png");
        assert_eq!(p2.file_name().unwrap(), "hero_2.png");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_slugify_and_validate_project_names() {
        assert_eq!(slugify_build_name("Starlight Academy!"), "starlight_academy");
        assert_eq!(slugify_build_name("별빛 아카데미"), "my_renpy_game");
        assert_eq!(slugify_build_name("My---Game 2"), "my_game_2");
        assert!(validate_build_name("starlight_2").is_ok());
        assert!(validate_build_name("별빛").is_err());
        assert!(validate_build_name("bad name").is_err());
        assert!(validate_build_name("bad:name").is_err());
        assert!(validate_folder_name("StarlightAcademy").is_ok());
        assert!(validate_folder_name("별빛 아카데미").is_ok());
        assert!(validate_folder_name("../escape").is_err());
        assert!(validate_folder_name("a/b").is_err());
    }

    #[test]
    fn test_scaffold_new_project_templates_and_korean_tl() {
        let sample_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sample-project");
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let parent = std::env::temp_dir().join(format!("renpy_studio_scaffold_{nanos}"));
        fs::create_dir_all(&parent).unwrap();

        for tpl in ["starter", "multichapter", "blank"] {
            let folder = format!("proj_{tpl}");
            let opts = NewProjectOptions {
                parent_dir: parent.to_string_lossy().to_string(),
                folder_name: folder.clone(),
                game_title: format!("테스트 게임 {tpl}"),
                build_name: format!("test_{tpl}"),
                version: "0.2".to_string(),
                language: "korean".to_string(),
                resolution_width: 1920,
                resolution_height: 1080,
                theme_mode: "dark".to_string(),
                accent_color: "#3b82f6".to_string(),
                template: tpl.to_string(),
                has_sound: true,
                has_music: true,
                has_voice: false,
                about_text: "Made with Ren'Py Studio".to_string(),
                custom_font_path: None,
            };
            let idx = scaffold_new_project(&opts, Some(&sample_root)).expect("scaffold should succeed");
            let root = std::path::Path::new(&idx.root_path);
            let game = root.join("game");
            assert!(game.join("options.rpy").is_file());
            assert!(game.join("gui.rpy").is_file());
            assert!(game.join("screens.rpy").is_file());
            assert!(game.join("tl/None/common.rpy").is_file());
            assert!(game.join("tl/None/screens.rpy").is_file());
            // Ensure The Question menu artwork is never copied
            assert!(!game.join("gui/main_menu.png").exists());
            assert!(!game.join("gui/game_menu.png").exists());
            // Ensure generated graph has zero broken jumps
            let graph = build_flow_graph(&idx);
            assert!(
                graph.warnings.iter().all(|w| w.kind != "broken_jump"),
                "template {tpl} produced broken jump: {:?}",
                graph.warnings
            );
            // Ensure tl/None converted translate header
            let tl_common = read_text_lossy(&game.join("tl/None/common.rpy")).unwrap();
            assert!(tl_common.contains("translate None strings:"));
            assert!(!tl_common.contains("translate korean strings:"));
            // Verify Korean font guard is emitted
            let gui_text = read_text_lossy(&game.join("gui.rpy")).unwrap();
            assert!(gui_text.contains("gui.init(1920, 1080)"));
            assert!(gui_text.contains("SourceHanSansLite.ttf"));
        }

        let _ = fs::remove_dir_all(&parent);
    }

    #[test]
    fn test_read_and_update_project_build_config_roundtrip() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_cfg_{nanos}"));
        let game = dir.join("game");
        fs::create_dir_all(&game).unwrap();
        fs::write(
            game.join("options.rpy"),
            "## user header comment\ndefine config.name = _(\"Old Title\")\ndefine build.name = \"old_game\"\ndefine config.version = \"1.0\"\ndefine config.save_directory = \"old_saves\"\ndefine gui.about = _(\"\"\"Line 1\nLine 2\"\"\")\ndefine config.has_sound = True\ndefine config.has_music = True\ndefine config.has_voice = False\n# keep this custom comment\ninit python:\n    build.classify('**~', None)\n",
        )
        .unwrap();
        fs::write(game.join("gui.rpy"), "init python:\n    gui.init(1280, 720)\n").unwrap();
        fs::write(game.join("script.rpy"), "label start:\n    \"hello\"\n    return\n").unwrap();

        let cfg = read_project_build_config(&dir).unwrap();
        assert_eq!(cfg.game_title, "Old Title");
        assert_eq!(cfg.build_name, "old_game");
        assert_eq!(cfg.version, "1.0");
        assert_eq!(cfg.resolution_width, 1280);
        assert!(cfg.validation_warnings.is_empty(), "warnings: {:?}", cfg.validation_warnings);

        let mut next = cfg.clone();
        next.game_title = "New Title".to_string();
        next.build_name = "new_game_2".to_string();
        next.version = "2.1.0".to_string();
        next.has_voice = true;
        next.archive_images = true;
        next.archive_scripts = true;
        next.resolution_width = 1920;
        next.resolution_height = 1080;
        next.about_text = "Credits line".to_string();

        let saved = update_project_build_config(&dir, &next).unwrap();
        assert_eq!(saved.game_title, "New Title");
        assert_eq!(saved.build_name, "new_game_2");
        assert_eq!(saved.version, "2.1.0");
        assert!(saved.has_voice);
        assert!(saved.archive_images);
        assert!(!saved.archive_audio);
        assert!(saved.archive_scripts);
        assert_eq!(saved.resolution_width, 1920);
        assert_eq!(saved.resolution_height, 1080);

        let raw_opt = read_text_lossy(&game.join("options.rpy")).unwrap();
        assert!(raw_opt.contains("## user header comment"));
        assert!(raw_opt.contains("# keep this custom comment"));
        assert!(raw_opt.contains("build.classify('**~', None)"));
        assert!(raw_opt.contains("build.classify('game/**.png', 'archive')"));
        assert!(raw_opt.contains("build.classify('game/**.rpyc', 'archive')"));

        let _ = fs::remove_dir_all(&dir);
    }
}

