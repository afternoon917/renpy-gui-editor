pub mod drafts;
pub mod graph;
pub mod gui_ops;
pub mod model;
pub mod parser;
pub mod project;
pub mod project_ops;
pub mod scene_state;
pub mod workspace_ops;

pub use graph::build_flow_graph;
pub use gui_ops::*;
pub use model::*;
pub use parser::{apply_edit_patch, delete_lines, format_block, insert_lines_after, move_block, parse_script, patch_block};
pub use project::{
    content_hash_bytes, derive_image_spec, detect_line_ending, format_text_for_disk,
    read_text_checked, read_text_lossy, resolve_game_dir, resolve_image_asset, sanitize_rel_path,
    scan_project, strip_windows_verbatim_prefix, unique_dest_path, write_text_atomic,
    ReadTextResult,
};
pub use project_ops::*;
pub use scene_state::evaluate_scene_state;
pub use workspace_ops::*;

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

    #[test]
    fn test_decode_base64_and_gui_apply_restore_roundtrip() {
        let decoded = decode_base64("data:image/png;base64,iVBORw0KGgo=").unwrap();
        assert_eq!(decoded, vec![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        assert!(decode_base64("not!valid").is_err());

        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_gui_{nanos}"));
        let game = dir.join("game");
        fs::create_dir_all(game.join("gui")).unwrap();
        let orig_gui = "## keep comment\r\ninit python:\r\n    gui.init(1920, 1080)\r\ndefine gui.accent_color = '#0099cc'\r\n@gui.variant\r\ndef small():\r\n    pass\r\n";
        fs::write(game.join("gui.rpy"), orig_gui).unwrap();
        let orig_tb = b"ORIG_TEXTBOX_PNG".to_vec();
        fs::write(game.join("gui/textbox.png"), &orig_tb).unwrap();

        let loaded = read_project_gui_design(&dir).unwrap();
        assert_eq!(loaded.resolution_width, 1920);
        assert_eq!(loaded.resolution_height, 1080);
        assert!(!loaded.has_backup);

        let req = ApplyGuiDesignRequest {
            design_json: "{\"name\":\"Test\"}".to_string(),
            gui_rpy_defines: vec![GuiDefineEntry {
                key: "gui.accent_color".to_string(),
                rhs: "'#ff66aa'".to_string(),
            }],
            patch_gui_rpy: true,
            styles_rpy_content: Some("## Auto-generated by Ren'Py Studio GUI Designer\ninit offset = 1\n".to_string()),
            write_styles_rpy: true,
            png_assets: vec![
                GuiPngAssetPayload {
                    rel_path: "gui/textbox.png".to_string(),
                    base64_png: "data:image/png;base64,iVBORw0KGgo=".to_string(),
                },
                GuiPngAssetPayload {
                    rel_path: "gui/button/new_skin.png".to_string(),
                    base64_png: "iVBORw0KGgo=".to_string(),
                },
            ],
            write_png_assets: true,
        };
        let res = apply_project_gui_design(&dir, &req).unwrap();
        assert!(res.backup_created);
        let mut partial = req.clone();
        partial.write_styles_rpy = false;
        partial.write_png_assets = false;
        let before = fs::read(game.join("gui_studio_styles.rpy")).unwrap();
        apply_project_gui_design(&dir, &partial).unwrap();
        assert_eq!(fs::read(game.join("gui_studio_styles.rpy")).unwrap(), before);
        assert_eq!(res.png_count, 2);

        let patched_gui = read_text_lossy(&game.join("gui.rpy")).unwrap();
        assert!(patched_gui.contains("## keep comment"));
        assert!(patched_gui.contains("@gui.variant"));
        assert!(patched_gui.contains("define gui.accent_color = '#ff66aa'"));
        assert!(game.join("gui/button/new_skin.png").is_file());
        assert!(dir.join(".renpy-studio/gui-backup/manifest.json").is_file());
        assert!(read_project_gui_design(&dir).unwrap().has_backup);

        // Restore original files
        let restored = restore_project_gui_backup(&dir).unwrap();
        assert!(restored.iter().any(|p| p == "game/gui.rpy"));
        assert_eq!(fs::read(game.join("gui/textbox.png")).unwrap(), orig_tb);
        assert!(!game.join("gui/button/new_skin.png").exists());
        assert!(!game.join("gui_studio_styles.rpy").exists());
        assert!(!dir.join(".renpy-studio/gui-backup").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_gui_apply_rejects_invalid_png_paths() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_gui_bad_{nanos}"));
        fs::create_dir_all(dir.join("game")).unwrap();
        fs::write(dir.join("game/gui.rpy"), "init python:\n    gui.init(1280, 720)\n").unwrap();

        for bad in ["../evil.png", "images/a.png", "gui/test.rpy"] {
            let req = ApplyGuiDesignRequest {
                design_json: "{}".to_string(),
                gui_rpy_defines: vec![],
                patch_gui_rpy: false,
                styles_rpy_content: None,
                write_styles_rpy: false,
                png_assets: vec![GuiPngAssetPayload {
                    rel_path: bad.to_string(),
                    base64_png: "iVBORw0KGgo=".to_string(),
                }],
                write_png_assets: true,
            };
            assert!(apply_project_gui_design(&dir, &req).is_err(), "expected err for {bad}");
        }
        assert!(!dir.join(".renpy-studio/gui-backup").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_scan_and_import_project_fonts() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_fonts_{nanos}"));
        let src_dir = std::env::temp_dir().join(format!("renpy_studio_fontsrc_{nanos}"));
        fs::create_dir_all(dir.join("game")).unwrap();
        fs::create_dir_all(&src_dir).unwrap();
        let src_font = src_dir.join("MyFont.ttf");
        fs::write(&src_font, b"FAKE_TTF").unwrap();

        let rel1 = import_project_font(&dir, &src_font).unwrap();
        let rel2 = import_project_font(&dir, &src_font).unwrap();
        assert_eq!(rel1, "fonts/MyFont.ttf");
        assert_eq!(rel2, "fonts/MyFont_1.ttf");

        let fonts = scan_project_fonts(&dir.join("game"));
        assert_eq!(fonts, vec!["fonts/MyFont.ttf", "fonts/MyFont_1.ttf"]);

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&src_dir);
    }

    #[test]
    fn test_workspace_zip_roundtrip_list_and_delete() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let base = std::env::temp_dir().join(format!("renpy_studio_ws_{nanos}"));
        let src = base.join("src_proj");
        let hub = base.join("hub");
        fs::create_dir_all(src.join("game/images")).unwrap();
        fs::create_dir_all(src.join(".renpy-studio/gui-backup")).unwrap();
        fs::write(src.join("game/script.rpy"), "label start:\n    \"Hello\"\n").unwrap();
        fs::write(src.join("game/script.rpyc"), b"compiled").unwrap();
        fs::write(src.join("game/images/bg test.png"), b"PNG").unwrap();
        fs::write(src.join(".renpy-studio/gui-backup/manifest.json"), "{}").unwrap();

        // Export to bytes (exclude .rpyc and gui-backup)
        let (fname, count, zip_bytes) = export_project_zip_to_bytes(&src, false).unwrap();
        assert_eq!(fname, "src_proj-source.zip");
        assert_eq!(count, 2);

        // Export to file
        let out_zip = base.join("out.zip");
        let (fcount, fsize) = export_project_zip_to_file(&src, &out_zip, true).unwrap();
        assert_eq!(fcount, 3);
        assert!(fsize > 0);

        // Base64 roundtrip
        let encoded = encode_base64(&zip_bytes);
        assert_eq!(decode_base64(&encoded).unwrap(), zip_bytes);

        // Import twice -> second gets unique folder name
        let idx1 = import_project_zip_bytes(&hub, &fname, &zip_bytes).unwrap();
        let idx2 = import_project_zip_bytes(&hub, &fname, &zip_bytes).unwrap();
        assert_ne!(idx1.root_path, idx2.root_path);
        assert_eq!(idx1.scripts.len(), 1);
        assert_eq!(idx1.images.len(), 1);

        let listed = list_managed_projects(&hub).unwrap();
        assert_eq!(listed.len(), 2);

        // Safe delete outside hub must fail
        assert!(delete_managed_project(&hub, &src).is_err());
        assert!(src.exists());

        // Safe delete inside hub succeeds
        delete_managed_project(&hub, std::path::Path::new(&idx1.root_path)).unwrap();
        assert_eq!(list_managed_projects(&hub).unwrap().len(), 1);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_workspace_zip_rejects_zip_slip() {
        use std::io::{Cursor, Write};
        use zip::write::SimpleFileOptions;
        use zip::{CompressionMethod, ZipWriter};

        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let base = std::env::temp_dir().join(format!("renpy_studio_slip_{nanos}"));
        let hub = base.join("hub");

        let mut cursor = Cursor::new(Vec::<u8>::new());
        {
            let mut w = ZipWriter::new(&mut cursor);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            w.start_file("../escape/script.rpy", opts).unwrap();
            w.write_all(b"label start:\n    return\n").unwrap();
            w.finish().unwrap();
        }
        let res = import_project_zip_bytes(&hub, "evil.zip", &cursor.into_inner());
        assert!(res.is_err());
        assert!(!base.join("escape").exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_workspace_import_asset_and_font_bytes() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_bytes_{nanos}"));
        fs::create_dir_all(dir.join("game")).unwrap();
        fs::write(dir.join("game/script.rpy"), "label start:\n    return\n").unwrap();

        let (added, idx) = import_asset_bytes_to_project(
            &dir,
            "images",
            &[ImportedAssetByte {
                file_name: "hero.png".to_string(),
                base64_data: encode_base64(b"FAKEPNG"),
            }],
        )
        .unwrap();
        assert_eq!(added, vec!["images/hero.png"]);
        assert_eq!(idx.images.len(), 1);

        // Reject unsupported asset extension
        assert!(import_asset_bytes_to_project(
            &dir,
            "images",
            &[ImportedAssetByte {
                file_name: "bad.exe".to_string(),
                base64_data: encode_base64(b"MZ"),
            }],
        )
        .is_err());

        // Import font bytes
        let font_rel = import_font_bytes_to_project(&dir, "TestFont.otf", b"OTFDATA").unwrap();
        assert_eq!(font_rel, "fonts/TestFont.otf");
        assert!(dir.join("game/fonts/TestFont.otf").is_file());
        assert!(import_font_bytes_to_project(&dir, "bad.txt", b"NO").is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_asset_folders_scan_create_and_move() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_folders_{nanos}"));
        fs::create_dir_all(dir.join("game/images/empty_sub")).unwrap();
        fs::create_dir_all(dir.join("game/audio")).unwrap();
        fs::create_dir_all(dir.join("game/tl/korean")).unwrap();
        fs::create_dir_all(dir.join("game/.hidden")).unwrap();
        fs::write(dir.join("game/script.rpy"), "label start:\n    return\n").unwrap();
        fs::write(dir.join("game/images/hero.png"), b"PNG1").unwrap();
        fs::write(dir.join("game/illurock.opus"), b"OPUS").unwrap();

        let idx0 = scan_project(&dir).unwrap();
        assert!(idx0.asset_folders.contains(&"images".to_string()));
        assert!(idx0.asset_folders.contains(&"images/empty_sub".to_string()));
        assert!(idx0.asset_folders.contains(&"audio".to_string()));
        assert!(!idx0.asset_folders.iter().any(|f| f.starts_with("tl")));
        assert!(!idx0.asset_folders.iter().any(|f| f.starts_with(".hidden")));

        let (created_img, idx1) =
            create_asset_folder_in_project(&dir, "images/characters/sylvie").unwrap();
        assert_eq!(created_img, "images/characters/sylvie");
        assert!(idx1.asset_folders.contains(&"images/characters".to_string()));
        assert!(idx1.asset_folders.contains(&"images/characters/sylvie".to_string()));

        let (created_aud, idx2) = create_asset_folder_in_project(&dir, "audio/bgm").unwrap();
        assert_eq!(created_aud, "audio/bgm");
        assert!(idx2.asset_folders.contains(&"audio/bgm".to_string()));

        assert!(create_asset_folder_in_project(&dir, "../evil").is_err());
        assert!(create_asset_folder_in_project(&dir, "tl/korean/sub").is_err());
        assert!(create_asset_folder_in_project(&dir, "scripts").is_err());

        // Move image into subfolder
        let (moved_img, idx3) =
            move_asset_file_in_project(&dir, "images/hero.png", "images/characters").unwrap();
        assert_eq!(moved_img, "images/characters/hero.png");
        assert!(!dir.join("game/images/hero.png").exists());
        assert!(dir.join("game/images/characters/hero.png").is_file());
        assert!(idx3.images.iter().any(|i| i.rel_path == "images/characters/hero.png"));

        // Handle name collision safely without overwriting
        fs::write(dir.join("game/images/hero.png"), b"PNG2").unwrap();
        let (moved_dup, _) =
            move_asset_file_in_project(&dir, "images/hero.png", "images/characters").unwrap();
        assert_eq!(moved_dup, "images/characters/hero_1.png");
        assert_eq!(fs::read(dir.join("game/images/characters/hero.png")).unwrap(), b"PNG1");
        assert_eq!(fs::read(dir.join("game/images/characters/hero_1.png")).unwrap(), b"PNG2");

        // Move root audio into audio/bgm
        let (moved_aud, idx4) =
            move_asset_file_in_project(&dir, "illurock.opus", "audio/bgm").unwrap();
        assert_eq!(moved_aud, "audio/bgm/illurock.opus");
        assert!(idx4.audio.iter().any(|a| a.rel_path == "audio/bgm/illurock.opus"));

        // Reject cross-type and script moves
        assert!(move_asset_file_in_project(&dir, "images/characters/hero.png", "audio/bgm").is_err());
        assert!(move_asset_file_in_project(&dir, "audio/bgm/illurock.opus", "images/characters").is_err());
        assert!(move_asset_file_in_project(&dir, "script.rpy", "images").is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_flow_graph_endings_and_full_preview() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_flow_{nanos}"));
        fs::create_dir_all(dir.join("game")).unwrap();
        let long_line = "It is only when I hear the sounds of shuffling feet and distant laughter that I realize how late it has truly become.";
        fs::write(
            dir.join("game/script.rpy"),
            format!(
                "label start:\n    \"{long_line}\"\n    menu:\n        \"Go now\":\n            jump marry\n        \"Wait\":\n            jump later\n\nlabel marry:\n    \"Happy forever.\"\n    \"{{b}}Good Ending.{{/b}}\"\n    return\n\nlabel later:\n    \"Too timid.\"\n    \"Bad Ending.\"\n    return\n"
            ),
        )
        .unwrap();

        let idx = scan_project(&dir).unwrap();
        let graph = build_flow_graph(&idx);
        let start = graph.nodes.iter().find(|n| n.label_name == "start").unwrap();
        assert_eq!(start.preview_text, long_line);
        assert!(start.preview_text.len() > 48);

        let endings: Vec<_> = graph.nodes.iter().filter(|n| n.is_ending).collect();
        assert_eq!(endings.len(), 2);
        assert!(endings.iter().any(|n| n.preview_text == "Good Ending."));
        assert!(endings.iter().any(|n| n.preview_text == "Bad Ending."));
        assert!(graph.warnings.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_write_text_atomic_replaces_cleanly_without_leftover_tmp() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_atomic_{nanos}"));
        let target = dir.join("game/script.rpy");

        // Creates parent directories and writes initial content
        write_text_atomic(&target, "label start:\n    \"초기 대사\"\n").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "label start:\n    \"초기 대사\"\n");

        // Overwrites atomically preserving Korean UTF-8 and CRLF
        let updated = "label start:\r\n    \"한글 저장 확인\"\r\n    return\r\n";
        write_text_atomic(&target, updated).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), updated);

        // No leftover .tmp files in game/
        let entries: Vec<_> = fs::read_dir(dir.join("game"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(entries, vec!["script.rpy".to_string()]);

        // Invalid parent path (regular file used as parent dir) returns Err
        let bad_target = target.join("child.rpy");
        assert!(write_text_atomic(&bad_target, "fail").is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_v031_parser_bom_utf8_and_edge_cases() {
        // 1. UTF-8 BOM + Korean outside quotes + inline # comment + quote-aware `show ... at`
        let script = "\u{feff}label start:\n    화자 \"안녕 with 세상\" # 주석\n    show expression \"meet at cafe.png\" at left # 위치\n    define n = Character(None, color=\"#ffffff\")\n    menu:\n        \"둘 다\":\n            call sub\n            jump end_lbl\nlabel sub:\n    return\nlabel end_lbl:\n    return\n";
        let blocks = parse_script(script);
        assert!(blocks.iter().any(|b| matches!(&b.kind, BlockKind::Label { name } if name == "start")));
        let dlg = blocks.iter().find(|b| matches!(&b.kind, BlockKind::Dialogue { .. })).unwrap();
        assert!(matches!(&dlg.kind, BlockKind::Dialogue { speaker: Some(sp), text, .. } if sp == "화자" && text == "안녕 with 세상"));

        let show_blk = blocks.iter().find(|b| matches!(&b.kind, BlockKind::Show { .. })).unwrap();
        assert!(matches!(&show_blk.kind, BlockKind::Show { image_spec, position: Some(pos), .. } if image_spec.contains("meet at cafe.png") && pos == "left"));

        // 2. Character(None) roundtrip
        let char_blk = blocks.iter().find(|b| matches!(&b.kind, BlockKind::DefineCharacter { .. })).unwrap();
        assert!(matches!(&char_blk.kind, BlockKind::DefineCharacter { var_name, display_name, .. } if var_name == "n" && display_name.is_empty()));
        let formatted_char = parser::format_block(&char_blk.kind, 0);
        assert!(formatted_char.contains("Character(None"), "got: {formatted_char}");

        // 3. MenuChoice emitting both call and jump edges in flow graph
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_v031_{nanos}"));
        fs::create_dir_all(dir.join("game")).unwrap();
        fs::write(dir.join("game/script.rpy"), script).unwrap();
        // Malformed short DefineImage must not panic scan_project
        fs::write(dir.join("game/bad_img.rpy"), "image bg = \"\n").unwrap();
        let idx = scan_project(&dir).unwrap();
        let graph = build_flow_graph(&idx);
        let has_call = graph.edges.iter().any(|e| e.kind == "menu" && e.target == "label:sub");
        let has_jump = graph.edges.iter().any(|e| e.kind == "menu" && e.target == "label:end_lbl");
        assert!(has_call, "expected menu call edge to label:sub, got: {:?}", graph.edges);
        assert!(has_jump, "expected menu jump edge to label:end_lbl, got: {:?}", graph.edges);

        // 4. Rapid sequential atomic writes
        let rapid = dir.join("game/rapid.rpy");
        for i in 0..8 {
            write_text_atomic(&rapid, &format!("label start:\n    \"{i}\"\n")).unwrap();
        }
        assert_eq!(fs::read_to_string(&rapid).unwrap(), "label start:\n    \"7\"\n");

        // 5. Empty file & trailing-newline patcher roundtrip
        let inserted = apply_edit_patch(
            "",
            &BlockEditPatch::InsertAfter {
                after_line: 0,
                text: "label start:".to_string(),
            },
        )
        .unwrap();
        assert!(inserted.contains("label start:"));
        let replaced = apply_edit_patch(
            "label start:\n    \"old\"\n",
            &BlockEditPatch::Replace {
                start_line: 2,
                end_line: 2,
                replacement: "    \"new\"".to_string(),
            },
        )
        .unwrap();
        assert_eq!(replaced, "label start:\n    \"new\"\n");

        // 6. Korean scaffold uses `init 1 python:` and safely escapes trailing `"` in about_text
        let opts = NewProjectOptions {
            parent_dir: dir.to_string_lossy().into_owned(),
            folder_name: "ko_test".to_string(),
            game_title: "테스트".to_string(),
            build_name: "ko_test".to_string(),
            version: "1.0".to_string(),
            language: "korean".to_string(),
            resolution_width: 1280,
            resolution_height: 720,
            theme_mode: "dark".to_string(),
            accent_color: "#3b82f6".to_string(),
            template: "blank".to_string(),
            has_sound: true,
            has_music: true,
            has_voice: false,
            about_text: "끝따옴표\"".to_string(),
            custom_font_path: None,
        };
        let created = scaffold_new_project(&opts, None).unwrap();
        let gui_rpy = fs::read_to_string(std::path::Path::new(&created.root_path).join("game/gui.rpy")).unwrap();
        assert!(gui_rpy.contains("init 1 python:"), "expected init 1 python: in korean gui.rpy");
        let options_rpy = fs::read_to_string(std::path::Path::new(&created.root_path).join("game/options.rpy")).unwrap();
        assert!(
            options_rpy.contains("define gui.about = _(\"\"\"끝따옴표\\\"\"\"\")"),
            "unexpected options.rpy gui.about: {options_rpy}"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_v032_lossless_inspector_patches_and_cp949_detection() {
        let format_rpy = concat!(
            "# 서식 보존 시험 원고\n",
            "define s = Character(\"실비\", color=\"#c8ffc8\", what_prefix=\"「\", what_suffix=\"」\", ctc=\"ctc_blink\")\n",
            "define e = Character(_(\"Eileen\"), color=\"#ffffff\")\n",
            "default love = 0\n",
            "\n",
            "label start(day=1, route=\"A\"):\n",
            "    s \"안녕, 오랜만이야.\"  # 톤: 밝게\n",
            "    menu where_to:\n",
            "        \"어디로 갈까?\"\n",
            "\n",
            "        \"학교로 간다.\":\n",
            "            # 호감도 이벤트\n",
            "            $ love += 1\n",
            "            s \"좋아, 학교로 가자.\"\n",
            "            jump school\n",
            "\n",
            "        \"집으로 간다.\" if love > 0:\n",
            "            \"우리는 집으로 돌아갔다.\"\n",
            "            $ day += 1\n",
            "    return\n",
            "\n",
            "label school:\n",
            "    return\n",
        );
        let blocks = parse_script(format_rpy);

        // 1. SAVE-01e: Menu choice text edit preserves menu name, caption, comments, python code, dialogue, and 2nd choice
        let menu_blk = blocks.iter().find(|b| matches!(b.kind, BlockKind::Menu { .. })).unwrap();
        let BlockKind::Menu { caption, caption_speaker, choices } = &menu_blk.kind else { unreachable!() };
        let mut edited_choices = choices.clone();
        edited_choices[0].text = "학교에 간다.".to_string();
        let menu_patched = apply_edit_patch(
            format_rpy,
            &BlockEditPatch::ReplaceKind {
                start_line: menu_blk.start_line,
                end_line: menu_blk.end_line,
                indent: menu_blk.indent,
                kind: BlockKind::Menu {
                    caption: caption.clone(),
                    caption_speaker: caption_speaker.clone(),
                    choices: edited_choices,
                },
            },
        )
        .unwrap();
        assert!(menu_patched.contains("    menu where_to:\n"));
        assert!(menu_patched.contains("        \"어디로 갈까?\"\n"));
        assert!(menu_patched.contains("        \"학교에 간다.\":\n"));
        assert!(menu_patched.contains("            # 호감도 이벤트\n"));
        assert!(menu_patched.contains("            $ love += 1\n"));
        assert!(menu_patched.contains("            s \"좋아, 학교로 가자.\"\n"));
        assert!(menu_patched.contains("            jump school\n"));
        assert!(menu_patched.contains("        \"집으로 간다.\" if love > 0:\n"));
        assert!(menu_patched.contains("            \"우리는 집으로 돌아갔다.\"\n"));
        assert!(menu_patched.contains("            $ day += 1\n"));
        let diff_count = format_rpy
            .lines()
            .zip(menu_patched.lines())
            .filter(|(a, b)| a != b)
            .count();
        assert_eq!(diff_count, 1, "expected only 1 changed line for menu edit");

        // 1b. Menu choice jump update + add choice preserves unaffected choices verbatim
        let mut edited_choices_2 = choices.clone();
        edited_choices_2[0].jump_target = Some("home".to_string());
        edited_choices_2.push(MenuChoice {
            text: "공원으로 간다.".to_string(),
            condition: None,
            start_line: 0,
            end_line: 0,
            jump_target: Some("park".to_string()),
            call_target: None,
        });
        let menu_patched_2 = apply_edit_patch(
            format_rpy,
            &BlockEditPatch::ReplaceKind {
                start_line: menu_blk.start_line,
                end_line: menu_blk.end_line,
                indent: menu_blk.indent,
                kind: BlockKind::Menu {
                    caption: caption.clone(),
                    caption_speaker: caption_speaker.clone(),
                    choices: edited_choices_2,
                },
            },
        )
        .unwrap();
        assert!(menu_patched_2.contains("            $ love += 1\n"));
        assert!(menu_patched_2.contains("            jump home\n"));
        assert!(menu_patched_2.contains("        \"공원으로 간다.\":\n"));
        assert!(menu_patched_2.contains("            jump park\n"));

        // 2. SAVE-01f: Character edit preserves extra kwargs and _() wrapper
        let char_s = blocks
            .iter()
            .find(|b| matches!(&b.kind, BlockKind::DefineCharacter { var_name, .. } if var_name == "s"))
            .unwrap();
        let char_s_patched = apply_edit_patch(
            format_rpy,
            &BlockEditPatch::ReplaceKind {
                start_line: char_s.start_line,
                end_line: char_s.end_line,
                indent: char_s.indent,
                kind: BlockKind::DefineCharacter {
                    var_name: "s".into(),
                    display_name: "실비아".into(),
                    color: Some("#c8ffc8".into()),
                    image_tag: None,
                },
            },
        )
        .unwrap();
        assert!(char_s_patched.contains(
            "define s = Character(\"실비아\", color=\"#c8ffc8\", what_prefix=\"「\", what_suffix=\"」\", ctc=\"ctc_blink\")\n"
        ));

        let char_e = blocks
            .iter()
            .find(|b| matches!(&b.kind, BlockKind::DefineCharacter { var_name, .. } if var_name == "e"))
            .unwrap();
        let char_e_patched = apply_edit_patch(
            format_rpy,
            &BlockEditPatch::ReplaceKind {
                start_line: char_e.start_line,
                end_line: char_e.end_line,
                indent: char_e.indent,
                kind: BlockKind::DefineCharacter {
                    var_name: "e".into(),
                    display_name: "Eileen2".into(),
                    color: Some("#112233".into()),
                    image_tag: None,
                },
            },
        )
        .unwrap();
        assert!(char_e_patched.contains("define e = Character(_(\"Eileen2\"), color=\"#112233\")\n"));

        // 3. SAVE-01g: Label rename preserves parameters; dialogue edit preserves trailing comment
        let lbl = blocks
            .iter()
            .find(|b| matches!(&b.kind, BlockKind::Label { name } if name == "start"))
            .unwrap();
        let lbl_patched = apply_edit_patch(
            format_rpy,
            &BlockEditPatch::ReplaceKind {
                start_line: lbl.start_line,
                end_line: lbl.end_line,
                indent: lbl.indent,
                kind: BlockKind::Label { name: "begin".into() },
            },
        )
        .unwrap();
        assert!(lbl_patched.contains("label begin(day=1, route=\"A\"):\n"));

        let dlg = blocks.iter().find(|b| matches!(b.kind, BlockKind::Dialogue { .. })).unwrap();
        let dlg_patched = apply_edit_patch(
            format_rpy,
            &BlockEditPatch::ReplaceKind {
                start_line: dlg.start_line,
                end_line: dlg.end_line,
                indent: dlg.indent,
                kind: BlockKind::Dialogue {
                    speaker: Some("s".into()),
                    attrs: vec![],
                    text: "안녕, 반가워.".into(),
                    transition: None,
                },
            },
        )
        .unwrap();
        assert!(dlg_patched.contains("    s \"안녕, 반가워.\"  # 톤: 밝게\n"));

        // 4. F-08: read_text_checked flags raw CP949 bytes and clears UTF-8 + BOM
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_v032_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        let cp949_path = dir.join("cp949.rpy");
        fs::write(&cp949_path, b"s \"\xbe\xc8\xb3\xe7\"\n").unwrap();
        let cp949_res = read_text_checked(&cp949_path).unwrap();
        assert!(cp949_res.had_invalid_utf8);

        let bom_path = dir.join("bom.rpy");
        fs::write(&bom_path, "\u{feff}label start:\n    \"안녕\"\n").unwrap();
        let bom_res = read_text_checked(&bom_path).unwrap();
        assert!(!bom_res.had_invalid_utf8);
        assert_eq!(bom_res.content, "label start:\n    \"안녕\"\n");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_v032_part2_crlf_bom_and_content_hash() {
        assert_eq!(detect_line_ending("a\r\nb\r\nc\r\n"), "crlf");
        assert_eq!(detect_line_ending("a\nb\nc\n"), "lf");
        assert_eq!(detect_line_ending("a\r\nb\nc\nd\n"), "lf");

        let crlf_bom_disk = format_text_for_disk("\u{feff}label start:\n    \"안녕\"\n", "crlf", true);
        assert!(crlf_bom_disk.starts_with('\u{feff}'));
        assert_eq!(crlf_bom_disk.matches('\u{feff}').count(), 1);
        assert_eq!(crlf_bom_disk, "\u{feff}label start:\r\n    \"안녕\"\r\n");

        let lf_clean = format_text_for_disk("\u{feff}label start:\r\n    \"안녕\"\r\n", "lf", false);
        assert_eq!(lf_clean, "label start:\n    \"안녕\"\n");

        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("renpy_studio_v032_p2_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("script.rpy");
        fs::write(&path, crlf_bom_disk.as_bytes()).unwrap();

        let r1 = read_text_checked(&path).unwrap();
        assert!(r1.has_bom);
        assert_eq!(r1.line_ending, "crlf");
        assert_eq!(r1.content, "label start:\r\n    \"안녕\"\r\n");

        // Same bytes -> identical hash; external edit -> different hash
        let r1_again = read_text_checked(&path).unwrap();
        assert_eq!(r1.content_hash, r1_again.content_hash);

        let updated = format_text_for_disk("label start:\n    \"수정됨\"\n", "crlf", true);
        fs::write(&path, updated.as_bytes()).unwrap();
        let r2 = read_text_checked(&path).unwrap();
        assert_ne!(r1.content_hash, r2.content_hash);
        assert!(r2.has_bom);
        assert_eq!(r2.line_ending, "crlf");

        let _ = fs::remove_dir_all(&dir);
    }
}
