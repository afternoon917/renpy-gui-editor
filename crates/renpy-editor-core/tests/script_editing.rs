use std::fs;
use std::path::PathBuf;

use renpy_editor_core::*;

fn replace_kind(src: &str, idx: usize, change: impl FnOnce(&mut BlockKind)) -> Result<String, String> {
    let b = parse_script(src).swap_remove(idx);
    let mut kind = b.kind;
    change(&mut kind);
    apply_edit_patch(
        src,
        &BlockEditPatch::ReplaceKind { start_line: b.start_line, end_line: b.end_line, indent: b.indent, kind },
    )
}

fn temp_project(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("renpy_studio_edit_{name}_{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(dir.join("game/images")).unwrap();
    dir
}

#[test]
fn escapes_survive_editing() {
    for line in [r#"e "100\% \{b} \[x] \u2014 a\ b""#, r#"e "a\\b \"q\" \n""#, r#"e "\\\\%\\n\\""#] {
        assert_eq!(format_block(&parse_script(line)[0].kind, 0), line);
    }
    let src = r#"e 'it\'s \d 100\%' with fade  # 메모"#;
    let out = replace_kind(src, 0, |k| {
        if let BlockKind::Dialogue { speaker, .. } = k {
            *speaker = Some("f".into());
        }
    })
    .unwrap();
    assert_eq!(out, src.replacen('e', "f", 1));
    for text in ["C:\\temp\\", "\\(^o^)/", "a\\\\b", "x\\\""] {
        let kind = BlockKind::Dialogue { speaker: None, attrs: vec![], text: text.into(), transition: None };
        assert_eq!(parse_script(&format_block(&kind, 0))[0].kind, kind);
    }
}

fn menu(body: &[&str]) -> String {
    let body: String = body.iter().map(|l| format!("            {l}\n")).collect();
    format!("label a:\n    menu:\n        \"A\":\n{body}    return\n")
}

fn edit_choice(src: &str, change: impl FnOnce(&mut MenuChoice)) -> String {
    replace_kind(src, 1, |k| {
        if let BlockKind::Menu { choices, .. } = k {
            change(&mut choices[0]);
        }
    })
    .unwrap()
}

#[test]
fn only_direct_choice_targets_are_edited() {
    let nested = ["if x:", "    jump good", "else:", "    call bad"];
    let src = menu(&nested);
    let out = edit_choice(&src, |c| {
        assert_eq!((&c.jump_target, &c.call_target), (&None, &None));
        c.jump_target = Some("end".into());
    });
    assert_eq!(out, menu(&[&nested[..], &["jump end"]].concat()));
    let with_return = menu(&["\"x\"", "return"]);
    assert_eq!(edit_choice(&with_return, |c| c.jump_target = Some("end".into())), menu(&["\"x\"", "jump end"]));
    assert_eq!(edit_choice(&with_return, |c| c.call_target = Some("sub".into())), menu(&["\"x\"", "call sub", "return"]));
    assert_eq!(edit_choice(&menu(&["jump b"]), |c| c.jump_target = None), menu(&["pass"]));
}

#[test]
fn character_kwargs_match_exactly() {
    let parse = |line: &str| match parse_script(line).swap_remove(0).kind {
        BlockKind::DefineCharacter { color, image_tag, .. } => (color, image_tag),
        other => panic!("{other:?}"),
    };
    assert_eq!(parse(r##"define a = Character("A", what_color="#000", show_side_image="s")"##), (None, None));
    assert_eq!(parse(r##"define a = Character("A", what_color="#000", color = "#fff")"##).0.as_deref(), Some("#fff"));
    let src = r##"define a = Character("A", color=gui.accent_color, who_color="#000")"##;
    let out = replace_kind(src, 0, |k| {
        if let BlockKind::DefineCharacter { display_name, .. } = k {
            *display_name = "B".into();
        }
    });
    assert_eq!(out.unwrap(), src.replace("\"A\"", "\"B\""));
}

#[test]
fn invalid_names_and_empty_menus_are_rejected() {
    let insert = |kind: BlockKind| {
        apply_edit_patch("label a:\n    pass\n", &BlockEditPatch::InsertKindAfter { after_line: 2, indent: 4, kind })
    };
    let label = |name: &str| BlockKind::Label { name: name.into() };
    let jump = |target: &str| BlockKind::Jump { target: target.into() };
    let call = |target: &str| BlockKind::Call { target: target.into() };
    for kind in [
        label("시작"),
        label(".local"),
        label("start.local"),
        jump("expression target"),
        jump(".local"),
        call("foo(1, x=(2))"),
        call("foo(1) from _c"),
        call("expression x"),
    ] {
        assert!(insert(kind.clone()).is_ok(), "{kind:?}");
    }
    for kind in [
        label("my scene"),
        label("1st"),
        label("a-b"),
        jump("two words"),
        jump("foo(1)"),
        call("foo(1"),
        call("two words"),
        BlockKind::Menu { caption: None, caption_speaker: None, choices: vec![] },
    ] {
        assert!(insert(kind.clone()).is_err(), "{kind:?}");
    }
}

const NESTED: &str = "label a:\n    if x:\n        \"1\"\n    else:\n        \"2\"\n    \"3\"\n    show e:\n        linear 1 xpos 0\n    return\n";

#[test]
fn deletes_keep_blocks_valid() {
    assert!(delete_lines(NESTED, 3, 3).unwrap().contains("    if x:\n        pass\n    else:\n"));
    assert_eq!(delete_lines(NESTED, 4, 4).unwrap(), NESTED.replace("    else:\n        \"2\"\n", ""));
    assert_eq!(delete_lines(NESTED, 7, 7).unwrap(), NESTED.replace("    show e:\n        linear 1 xpos 0\n", ""));
    assert_eq!(
        delete_lines("label a:\n    pass\nlabel b:\n    return\n", 3, 3).unwrap(),
        "label a:\n    pass\n    return\n"
    );
    assert!(delete_lines(NESTED, 2, 2).is_err());
    assert!(delete_lines("label a:\n    menu:\n        \"A\":\n            pass\n", 3, 3).is_err());
}

#[test]
fn moves_and_inserts_take_the_destination_indent() {
    assert!(move_block(NESTED, 5, 5, 6).unwrap().contains("    else:\n        pass\n    \"3\"\n    \"2\"\n"));
    assert!(move_block(NESTED, 6, 6, 4).unwrap().contains("    else:\n        \"3\"\n        \"2\"\n"));
    assert!(move_block(NESTED, 7, 7, 8).unwrap().ends_with("    return\n    show e:\n        linear 1 xpos 0\n"));
    assert!(move_block(NESTED, 2, 2, 6).is_err());
    assert!(move_block(NESTED, 6, 6, 7).is_err());
    let insert = |after_line: usize, indent: usize| {
        let kind = BlockKind::Scene { image_spec: "bg".into(), transition: None };
        let out = apply_edit_patch(NESTED, &BlockEditPatch::InsertKindAfter { after_line, indent, kind }).unwrap();
        out.lines().nth(after_line).unwrap().to_string()
    };
    assert_eq!(insert(1, 0), "    scene bg");
    assert_eq!(insert(2, 4), "        scene bg");
    assert_eq!(insert(5, 4), "    scene bg");
    assert_eq!(insert(5, 8), "        scene bg");
}

#[test]
fn image_names_come_from_the_file_name() {
    let spec = |p: &str| derive_image_spec(p).0;
    assert_eq!(spec("images/bg/room.png"), "room");
    assert_eq!(spec("images/Eileen_Happy.png"), "eileen_happy");
    assert_eq!(spec("images/eileen happy@1.5.png"), "eileen happy");
    // The seventh byte of these falls inside a Hangul character.
    assert_eq!(spec("배경화면.png"), "배경화면");
    assert_eq!(spec("bg/교실.png"), "교실");
}

#[test]
fn scan_lists_only_definitions_backed_by_project_files() {
    let dir = temp_project("images");
    fs::write(dir.join("outside.png"), b"PNG").unwrap();
    fs::write(dir.join("game/images/logo.png"), b"PNG").unwrap();
    fs::write(dir.join("game/images/x.png"), b"PNG").unwrap();
    let absolute = dir.join("outside.png").to_string_lossy().replace('\\', "/");
    fs::write(
        dir.join("game/script.rpy"),
        format!(
            "image logo = \"images/logo.png\"\nimage bg = 'x.png'\nimage black = \"#000\"\nimage gone = \"images/no.png\"\nimage up = \"../outside.png\"\nimage abs = \"{absolute}\"\nlabel start:\n    scene up\n"
        ),
    )
    .unwrap();
    let index = scan_project(&dir).unwrap();
    let rows: Vec<(&str, &str)> = index.images.iter().map(|i| (i.spec.as_str(), i.rel_path.as_str())).collect();
    assert_eq!(rows, [("bg", "images/x.png"), ("logo", "images/logo.png"), ("x", "images/x.png")]);
    let scene = evaluate_scene_state(&index, "label start:\n    scene up\n", 2);
    assert_eq!(scene.background_path, None);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn nested_choice_jumps_stay_linked_in_the_graph() {
    let dir = temp_project("graph");
    fs::write(dir.join("game/script.rpy"), menu(&["if x:", "    jump good"]) + "label good:\n    return\n").unwrap();
    let graph = build_flow_graph(&scan_project(&dir).unwrap());
    assert!(graph.edges.iter().any(|e| e.kind == "menu" && e.target == "label:good"));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn labels_are_not_deleted_from_under_their_body() {
    for (src, start, end) in [
        ("define e = Character(\"E\")\n\nlabel start:\n    e \"hi\"\n    return\n", 3, 3),
        ("define e = Character(\"E\")\nlabel start:\n    return\n", 1, 2),
        ("label start:\n    e \"hi\"\n", 1, 1),
    ] {
        assert!(delete_lines(src, start, end).unwrap_err().contains("라벨 밖"));
    }
    assert_eq!(delete_lines("define a = 1\nlabel start:\n    return\n", 2, 3).unwrap(), "define a = 1\n");
    assert_eq!(delete_lines("label a:\n    pass\nlabel b:\n    return\n", 3, 3).unwrap(), "label a:\n    pass\n    return\n");
}

#[test]
fn moves_past_comments_only_swap_lines() {
    for ind in ["  ", "   ", "    ", "        "] {
        let head = format!("label start:\n{ind}if x:\n");
        let (say, note) = (format!("{ind}{ind}e \"hi\"\n"), format!("{ind}{ind}# note\n"));
        let tail = format!("{ind}return\n");
        let (before, after) = (format!("{head}{say}{note}{tail}"), format!("{head}{note}{say}{tail}"));
        assert_eq!(move_block(&before, 3, 3, 4).unwrap(), after);
        assert_eq!(move_block(&after, 4, 4, 2).unwrap(), before);
    }
    let up = move_block("# Chapter 1\nlabel start:\n    e \"hi\"\n", 2, 2, 0).unwrap();
    assert_eq!(up, "label start:\n# Chapter 1\n    e \"hi\"\n");
    let down = move_block("label start:\n    # note\n    e \"hi\"\n", 1, 1, 2).unwrap();
    assert_eq!(down, "    # note\nlabel start:\n    e \"hi\"\n");
    assert!(move_block("define a = 1\nlabel start:\n    e \"hi\"\n", 2, 2, 0).unwrap_err().contains("라벨 밖"));
}
