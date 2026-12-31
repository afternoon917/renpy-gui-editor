//! Regression tests for settings save, GUI apply/restore, ZIP import/export and asset moves.
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use renpy_editor_core::*;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "renpy_studio_file_ops_{}_{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    fn write(&self, rel: &str, body: impl AsRef<[u8]>) {
        let path = self.0.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, body).unwrap();
    }

    fn read(&self, rel: &str) -> String {
        fs::read_to_string(self.0.join(rel)).unwrap()
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const OPTIONS: &str = "\u{feff}## header\r\ndefine config.name = _(\"Old\")  # title\r\ndefine build.name = \"old\"\r\ndefine config.version = \"1.0\"\r\ndefine build.version = \"1.0\"\r\ndefine config.save_directory = \"old-1\"\r\ndefine gui.about = _p(\"\"\"\r\n\"\"\")\r\ndefine config.has_sound = True\r\ndefine config.has_music = True\r\ndefine config.has_voice = False\r\n";
const GUI: &str = "init python:\n    gui.init(1280, 720)\n\ndefine gui.text_size = 22\n";

fn project() -> TempDir {
    let dir = TempDir::new();
    dir.write("game/options.rpy", OPTIONS);
    dir.write("game/gui.rpy", GUI);
    dir.write("game/script.rpy", "label start:\n    return\n");
    dir
}

fn apply(dir: &TempDir, defines: &[(&str, &str)]) -> Result<ApplyGuiDesignResult, String> {
    apply_with(dir, defines, |_| {})
}

fn apply_with(
    dir: &TempDir,
    defines: &[(&str, &str)],
    edit: impl FnOnce(&mut ApplyGuiDesignRequest),
) -> Result<ApplyGuiDesignResult, String> {
    let mut req = ApplyGuiDesignRequest {
        design_json: "{}".to_string(),
        gui_rpy_defines: defines
            .iter()
            .map(|(key, rhs)| GuiDefineEntry {
                key: key.to_string(),
                rhs: rhs.to_string(),
            })
            .collect(),
        patch_gui_rpy: true,
        styles_rpy_content: None,
        write_styles_rpy: false,
        png_assets: vec![],
        write_png_assets: false,
    };
    edit(&mut req);
    apply_project_gui_design(&dir.0, &req)
}

#[test]
fn unchanged_settings_leave_both_files_byte_identical() {
    let dir = project();
    let cfg = read_project_build_config(&dir.0).unwrap();
    assert_eq!(cfg.about_text, "");
    update_project_build_config(&dir.0, &cfg).unwrap();
    assert_eq!(dir.read("game/options.rpy"), OPTIONS);
    assert_eq!(dir.read("game/gui.rpy"), GUI);
}

#[test]
fn changed_settings_keep_bom_crlf_comment_and_about_wrapper() {
    let dir = project();
    let mut cfg = read_project_build_config(&dir.0).unwrap();
    cfg.game_title = "New".to_string();
    cfg.about_text = "First\n\nSecond".to_string();
    cfg.resolution_width = 1920;
    cfg.resolution_height = 1080;
    let saved = update_project_build_config(&dir.0, &cfg).unwrap();
    assert_eq!(saved.about_text, "First\n\nSecond");
    assert_eq!(
        dir.read("game/options.rpy"),
        OPTIONS
            .replace("_(\"Old\")  # title", "_(\"New\")  # title")
            .replace("_p(\"\"\"\r\n\"\"\")", "_p(\"\"\"\r\nFirst\r\n\r\nSecond\r\n\"\"\")")
    );
    assert_eq!(dir.read("game/gui.rpy"), GUI.replace("1280, 720", "1920, 1080"));
}

#[test]
fn non_utf8_files_are_refused_before_anything_is_written() {
    let dir = project();
    let mut cfg = read_project_build_config(&dir.0).unwrap();
    cfg.game_title = "New".to_string();
    let cp949_gui = b"# \xb9\xe8\xb0\xe6\ndefine gui.text_size = 22\n";
    dir.write("game/gui.rpy", cp949_gui);

    let err = update_project_build_config(&dir.0, &cfg).unwrap_err();
    assert!(err.contains("gui.rpy") && err.contains("UTF-8"), "{err}");
    assert_eq!(dir.read("game/options.rpy"), OPTIONS);

    assert!(apply(&dir, &[("gui.text_size", "30")]).unwrap_err().contains("UTF-8"));
    assert_eq!(fs::read(dir.0.join("game/gui.rpy")).unwrap(), cp949_gui);
    assert!(!dir.0.join(".renpy-studio").exists());
}

#[test]
fn gui_patch_handles_multiline_values_duplicates_and_comments() {
    let dir = project();
    dir.write(
        "game/gui.rpy",
        "define gui.frame_borders = Borders(\n    4, 4, # left )\n    4, 4)  # keep\ndefine gui.text_size = 20\ndefine gui.text_size = 22 # effective\ndefine gui.note = \"\"\"\ndefine gui.text_size = 1\n\"\"\"\n",
    );
    apply(&dir, &[("gui.frame_borders", "Borders(1, 2, 3, 4)"), ("gui.text_size", "30"), ("gui.new", "None")]).unwrap();
    assert_eq!(
        dir.read("game/gui.rpy"),
        "define gui.frame_borders = Borders(1, 2, 3, 4)  # keep\ndefine gui.text_size = 20\ndefine gui.text_size = 30 # effective\ndefine gui.note = \"\"\"\ndefine gui.text_size = 1\n\"\"\"\n\ndefine gui.new = None"
    );
}

#[test]
fn gui_apply_accepts_only_literal_values() {
    let dir = project();
    for ok in [
        "22", "-4", "0.300000", "True", "None", "'#cc6600'", r#""fonts/a \"b\" \\ c.ttf""#, "Borders(4, 4, 4, -1)",
        "gui.accent_color", "(1, 'a, b', None)",
    ] {
        assert!(apply(&dir, &[("gui.x", ok)]).is_ok(), "{ok}");
    }
    let before = dir.read("game/gui.rpy");
    for bad in [
        "", "len('a')", "'a' + 'b'", "'a' 'b'", r#""a\""#, "'''a'''", "Borders(1, 2, 3, len('a'))", "Borders(1, 2, 3)",
        "gui.a.b", "(1, len('a'))", "()", "1 # note", "1e5", "NaN",
    ] {
        assert!(apply(&dir, &[("gui.x", bad)]).is_err(), "{bad}");
    }
    assert_eq!(dir.read("game/gui.rpy"), before);
}

#[test]
fn restore_only_touches_files_studio_wrote_and_keeps_a_snapshot() {
    let dir = project();
    apply_with(&dir, &[], |r| {
        r.patch_gui_rpy = false;
        r.styles_rpy_content = Some("## Auto-generated by Ren'Py Studio GUI Designer\n".to_string());
        r.write_styles_rpy = true;
    })
    .unwrap();
    dir.write("game/gui.rpy", "# hand edited\n");
    let restored = restore_project_gui_backup(&dir.0).unwrap();
    assert!(!restored.iter().any(|p| p.contains("gui.rpy")), "{restored:?}");
    assert_eq!(dir.read("game/gui.rpy"), "# hand edited\n");
    assert!(!dir.0.join("game/gui_studio_styles.rpy").exists());
    assert!(dir.0.join(".renpy-studio/gui-before-restore/gui_studio_styles.rpy").is_file());
    assert!(dir.0.join(".renpy-studio/gui-before-restore/gui-design.json").is_file());

    // Unpatched first, patched later: the original is the file before the first patch.
    apply_with(&dir, &[], |r| r.patch_gui_rpy = false).unwrap();
    dir.write("game/gui.rpy", GUI);
    apply(&dir, &[("gui.text_size", "30")]).unwrap();
    let after_first_patch = dir.read("game/gui.rpy");
    apply(&dir, &[("gui.text_size", "40")]).unwrap();
    assert_eq!(dir.read(".renpy-studio/gui-backup/gui.rpy.prev"), after_first_patch);
    let current = dir.read("game/gui.rpy");
    restore_project_gui_backup(&dir.0).unwrap();
    assert_eq!(dir.read("game/gui.rpy"), GUI);
    assert_eq!(dir.read(".renpy-studio/gui-before-restore/gui.rpy"), current);
    assert!(!dir.0.join(".renpy-studio/gui-before-restore/gui_studio_styles.rpy").exists());
}

#[test]
fn restore_treats_old_manifests_as_patched() {
    let dir = project();
    dir.write(
        ".renpy-studio/gui-backup/manifest.json",
        r#"{"created_at_epoch":0,"had_gui_rpy":true,"had_styles_rpy":false,"backed_up_pngs":[],"created_pngs":[]}"#,
    );
    dir.write(".renpy-studio/gui-backup/gui.rpy", "# original\n");
    restore_project_gui_backup(&dir.0).unwrap();
    assert_eq!(dir.read("game/gui.rpy"), "# original\n");
}

#[cfg(unix)]
#[test]
fn writes_through_links_leaving_the_project_are_refused() {
    use std::os::unix::fs::symlink;
    let outside = TempDir::new();
    outside.write("target.rpy", GUI);
    let dir = project();
    apply(&dir, &[("gui.text_size", "30")]).unwrap();
    let cfg = read_project_build_config(&dir.0).unwrap();

    let gui = dir.0.join("game/gui.rpy");
    for target in [outside.0.join("target.rpy"), outside.0.join("missing.rpy")] {
        fs::remove_file(&gui).unwrap();
        symlink(&target, &gui).unwrap();
        assert!(restore_project_gui_backup(&dir.0).is_err());
        assert!(apply(&dir, &[("gui.text_size", "30")]).is_err());
        assert!(update_project_build_config(&dir.0, &cfg).is_err());
    }
    assert_eq!(outside.read("target.rpy"), GUI);
    assert!(!outside.0.join("missing.rpy").exists());

    // A link that stays inside the project is followed and kept.
    fs::remove_file(&gui).unwrap();
    dir.write("shared/gui.rpy", GUI);
    symlink(dir.0.join("shared/gui.rpy"), &gui).unwrap();
    apply(&dir, &[("gui.text_size", "31")]).unwrap();
    assert!(gui.is_symlink());
    assert!(dir.read("shared/gui.rpy").contains("gui.text_size = 31"));
}

#[cfg(unix)]
#[test]
fn a_linked_game_folder_can_still_be_edited() {
    use std::os::unix::fs::symlink;
    let shared = project();
    let outside = TempDir::new();
    outside.write("target.rpy", GUI);
    let dir = TempDir::new();
    symlink(shared.0.join("game"), dir.0.join("game")).unwrap();

    let mut cfg = read_project_build_config(&dir.0).unwrap();
    cfg.game_title = "New".to_string();
    update_project_build_config(&dir.0, &cfg).unwrap();
    assert!(shared.read("game/options.rpy").contains("New"));
    apply(&dir, &[("gui.text_size", "30")]).unwrap();
    assert!(shared.read("game/gui.rpy").contains("gui.text_size = 30"));
    restore_project_gui_backup(&dir.0).unwrap();
    assert!(shared.read("game/gui.rpy").contains("gui.text_size = 22"));

    // A link below game/ that leaves both folders is still refused.
    let gui = shared.0.join("game/gui.rpy");
    fs::remove_file(&gui).unwrap();
    symlink(outside.0.join("target.rpy"), &gui).unwrap();
    assert!(update_project_build_config(&dir.0, &cfg).is_err());
    assert!(apply(&dir, &[("gui.text_size", "30")]).is_err());
    assert_eq!(outside.read("target.rpy"), GUI);
}

fn zip_of(entries: &[&str]) -> Vec<u8> {
    let mut cursor = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(&mut cursor);
    for name in entries {
        writer.start_file(*name, SimpleFileOptions::default()).unwrap();
        writer.write_all(name.as_bytes()).unwrap();
    }
    writer.finish().unwrap();
    cursor.into_inner()
}

#[test]
fn zip_import_finds_the_wrapper_next_to_stray_files() {
    let dir = TempDir::new();
    let zip = zip_of(&[
        "README.txt",
        "notes.txt",
        "MyGame/README.txt",
        "MyGame/game/script.rpy",
        "MyGame/game/images/tmp/a.png",
        "MyGame/game/images/cache/b.png",
        "MyGame/game/saves/1.save",
        "MyGame/tmp/x.txt",
    ]);
    let index = import_project_zip_bytes(&dir.0, "up.zip", &zip).unwrap();
    let root = Path::new(&index.root_path);
    assert_eq!(root.file_name().unwrap(), "MyGame");
    assert!(root.join("game/script.rpy").is_file());
    assert!(root.join("game/images/tmp/a.png").is_file());
    assert!(root.join("game/images/cache/b.png").is_file());
    assert!(!root.join("game/saves").exists() && !root.join("tmp").exists());
    assert!(root.join("notes.txt").is_file());
    assert_eq!(fs::read_to_string(root.join("README.txt")).unwrap(), "MyGame/README.txt");
    assert_eq!(fs::read_to_string(root.join("README_1.txt")).unwrap(), "README.txt");

    let err = import_project_zip_bytes(&dir.0, "two.zip", &zip_of(&["A/game/script.rpy", "B/game/script.rpy"]));
    assert!(err.unwrap_err().contains("A, B"));

    // Loose scripts still become a project of their own.
    let loose = import_project_zip_bytes(&dir.0, "loose.zip", &zip_of(&["script.rpy", "images/a.png"])).unwrap();
    assert!(Path::new(&loose.root_path).join("game/images/a.png").is_file());
}

/// Rewrites a same-length ASCII placeholder as raw bytes, leaving the UTF-8 flag unset.
#[test]
fn zip_import_does_not_take_an_asset_folder_for_the_project() {
    let projects = TempDir::new();
    let import = |entries: &[&str]| import_project_zip_bytes(&projects.0, "my.zip", &zip_of(entries));

    for entries in [
        &["script.rpy", "options.rpy", "images/game/bg.png"][..],
        &["script.rpy", "options.rpy", "images/game/bg.png", "audio/game/a.ogg"],
        &["story/script.rpy", "story/options.rpy", "images/game/bg.png"],
    ] {
        let index = import(entries).unwrap();
        let game = Path::new(&index.root_path).join("game");
        assert_eq!(index.scripts.len(), 2, "{entries:?}");
        for entry in entries {
            assert!(game.join(entry).is_file(), "{entry}");
        }
    }

    // The wrapper is the folder whose game/ has scripts, compiled or archived ones included.
    for script in ["Proj/game/script.rpy", "Proj/game/a/script.rpyc", "Proj/game/scripts.rpa"] {
        let index = import(&[script, "extras/game/cover.png"]).unwrap();
        let root = Path::new(&index.root_path);
        assert!(root.join(script.strip_prefix("Proj/").unwrap()).is_file(), "{script}");
    }
    // Projects without any script still import, and two real projects are still refused.
    let index = import(&["Art/game/images/bg.png"]).unwrap();
    assert!(Path::new(&index.root_path).join("game/images/bg.png").is_file());
    assert!(import(&["A/game/script.rpy", "B/game/script.rpy"]).is_err());
}

fn with_raw_name(mut zip: Vec<u8>, placeholder: &[u8], raw: &[u8]) -> Vec<u8> {
    assert_eq!(placeholder.len(), raw.len());
    for i in 0..=zip.len() - raw.len() {
        if &zip[i..i + raw.len()] == placeholder {
            zip[i..i + raw.len()].copy_from_slice(raw);
        }
    }
    zip
}

#[test]
fn zip_import_refuses_unflagged_korean_names_only() {
    let dir = TempDir::new();
    let zip = zip_of(&["game/script.rpy", "game/images/XXXX.png"]);
    let cp949 = with_raw_name(zip, b"XXXX", b"\xb9\xe8\xb0\xe6");
    let err = import_project_zip_bytes(&dir.0, "a.zip", &cp949).unwrap_err();
    assert!(err.contains("UTF-8"), "{err}");
    assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 0);

    let flagged = zip_of(&["game/script.rpy", "game/images/배경.png"]);
    let index = import_project_zip_bytes(&dir.0, "b.zip", &flagged).unwrap();
    assert!(Path::new(&index.root_path).join("game/images/배경.png").is_file());

    // A genuine CP437 name (é) is fine.
    let latin = with_raw_name(zip_of(&["game/script.rpy", "game/images/cafX.png"]), b"cafX", b"caf\x82");
    let index = import_project_zip_bytes(&dir.0, "c.zip", &latin).unwrap();
    assert!(Path::new(&index.root_path).join("game/images/café.png").is_file());
}

#[test]
fn zip_export_keeps_nested_folders_and_reports_sensitive_files() {
    let dir = project();
    for rel in [
        "game/images/tmp/a.png",
        "game/images/saves/b.png",
        "game/saves/1.save",
        "game/cache/x.bin",
        "tmp/x.txt",
        ".renpy-studio/gui-before-restore/gui.rpy",
        ".renpy-studio/designs/d.json",
        "android.keystore",
    ] {
        dir.write(rel, "x");
    }
    let (report, bytes) = export_project_zip_to_bytes_with_report(&dir.0, false).unwrap();
    let archive = ZipArchive::new(Cursor::new(bytes)).unwrap();
    let mut names: Vec<&str> = archive.file_names().map(|n| n.split_once('/').unwrap().1).collect();
    names.sort_unstable();
    assert_eq!(
        names,
        [
            ".renpy-studio/designs/d.json",
            "android.keystore",
            "game/gui.rpy",
            "game/images/saves/b.png",
            "game/images/tmp/a.png",
            "game/options.rpy",
            "game/script.rpy",
        ]
    );
    assert_eq!(report.file_count, names.len());
    assert_eq!(report.sensitive_files, ["android.keystore"]);
    assert_eq!(report.warnings.len(), 1);
}

#[test]
fn zip_export_inside_the_project_excludes_itself_and_leaves_no_temp_file() {
    let dir = project();
    let dest = dir.0.join("out.zip");
    for _ in 0..2 {
        let report = export_project_zip_to_file_with_report(&dir.0, &dest, false).unwrap();
        assert_eq!(report.file_count, 3);
        assert_eq!(report.size_bytes, fs::metadata(&dest).unwrap().len());
    }
    let mut names: Vec<_> = fs::read_dir(&dir.0).unwrap().map(|e| e.unwrap().file_name()).collect();
    names.sort();
    assert_eq!(names, ["game", "out.zip"]);

    let kept = fs::read(&dest).unwrap();
    assert!(export_project_zip_to_file(&dir.0.join("missing"), &dest, false).is_err());
    assert_eq!(fs::read(&dest).unwrap(), kept);
}

#[cfg(unix)]
#[test]
fn zip_export_reports_links_it_left_out() {
    let dir = project();
    let outside = TempDir::new();
    std::os::unix::fs::symlink(&outside.0, dir.0.join("game/images")).unwrap();
    let (report, _) = export_project_zip_to_bytes_with_report(&dir.0, false).unwrap();
    assert_eq!(report.skipped_links, ["game/images"]);
    assert!(report.warnings[0].contains("game/images"));
}

#[test]
fn asset_import_validates_every_file_before_writing() {
    let dir = project();
    let file = |name: &str| ImportedAssetByte {
        file_name: name.to_string(),
        base64_data: encode_base64(b"PNG"),
    };
    for bad in ["b.gif", "nul.png"] {
        assert!(import_asset_bytes_to_project(&dir.0, "images", &[file("a.png"), file(bad)]).is_err());
        assert!(!dir.0.join("game/images").exists(), "{bad}");
    }
}

/// A link to the same folder stands in for a case-insensitive disk (`images/BG` = `images/bg`).
#[cfg(unix)]
#[test]
fn moving_into_the_same_folder_under_another_name_keeps_the_file() {
    let dir = project();
    dir.write("game/images/bg/room.png", "x");
    dir.write("game/images/other.png", "x");
    std::os::unix::fs::symlink(dir.0.join("game/images/bg"), dir.0.join("game/images/BG")).unwrap();
    let (rel, _) = move_asset_file_in_project(&dir.0, "images/bg/room.png", "images/BG").unwrap();
    assert_eq!(rel, "images/bg/room.png");
    assert!(dir.0.join("game/images/bg/room.png").is_file());
    let (rel, _) = move_asset_file_in_project(&dir.0, "images/other.png", "images/BG").unwrap();
    assert_eq!(rel, "images/bg/other.png");
}

#[test]
fn windows_reserved_names_are_rejected() {
    for bad in ["CON", "nul", "aux.txt", "Com1", "LPT9"] {
        assert!(validate_folder_name(bad).is_err(), "{bad}");
    }
    for ok in ["console", "com", "COM10", "auxiliary", "별빛"] {
        assert!(validate_folder_name(ok).is_ok(), "{ok}");
    }
}

#[test]
fn starter_dialogue_escapes_brackets_in_the_title() {
    let dir = TempDir::new();
    let mut opts = NewProjectOptions {
        parent_dir: dir.0.to_string_lossy().to_string(),
        folder_name: String::new(),
        game_title: "[데모] {별빛}".to_string(),
        build_name: "demo".to_string(),
        version: "1.0".to_string(),
        language: String::new(),
        resolution_width: 1280,
        resolution_height: 720,
        theme_mode: "dark".to_string(),
        accent_color: "#3b82f6".to_string(),
        template: "starter".to_string(),
        has_sound: true,
        has_music: true,
        has_voice: false,
        about_text: String::new(),
        custom_font_path: None,
    };
    for lang in ["korean", "english", "japanese"] {
        opts.folder_name = lang.to_string();
        opts.language = lang.to_string();
        scaffold_new_project(&opts, None).unwrap();
        assert!(dir.read(&format!("{lang}/game/script.rpy")).contains("[[데모] {{별빛}"));
        assert!(dir.read(&format!("{lang}/game/options.rpy")).contains("_(\"[데모] {별빛}\")"));
    }
}

#[test]
fn new_asset_folders_reject_reserved_names() {
    let dir = project();
    assert!(create_asset_folder_in_project(&dir.0, "images/aux").is_err());
    assert!(create_asset_folder_in_project(&dir.0, "images/COM1/bg").is_err());
    assert!(create_asset_folder_in_project(&dir.0, "images/auxiliary").is_ok());
    // Existing scripts with such names stay readable, so the path check itself accepts them.
    assert!(sanitize_rel_path("aux.rpy").is_ok());
}
