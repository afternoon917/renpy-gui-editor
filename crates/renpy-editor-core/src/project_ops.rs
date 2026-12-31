use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::model::ProjectIndex;
use crate::project::{
    read_text_checked, read_text_lossy, resolve_game_dir, scan_project, strip_windows_verbatim_prefix,
    write_text_atomic, ReadTextResult,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewProjectOptions {
    pub parent_dir: String,
    pub folder_name: String,
    pub game_title: String,
    pub build_name: String,
    pub version: String,
    /// "korean" | "english" | "japanese"
    pub language: String,
    pub resolution_width: u32,
    pub resolution_height: u32,
    /// "dark" | "light"
    pub theme_mode: String,
    pub accent_color: String,
    /// "starter" | "multichapter" | "blank"
    pub template: String,
    pub has_sound: bool,
    pub has_music: bool,
    pub has_voice: bool,
    pub about_text: String,
    pub custom_font_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectBuildConfig {
    pub game_title: String,
    pub build_name: String,
    pub version: String,
    pub save_directory: String,
    pub about_text: String,
    pub has_sound: bool,
    pub has_music: bool,
    pub has_voice: bool,
    pub archive_images: bool,
    pub archive_audio: bool,
    pub archive_scripts: bool,
    pub resolution_width: u32,
    pub resolution_height: u32,
    pub has_options_rpy: bool,
    pub has_gui_rpy: bool,
    pub has_android_config: bool,
    pub validation_warnings: Vec<String>,
}

const ARCHIVE_BLOCK_START: &str = "    # --- Ren'Py Studio Archive Rules ---";
const ARCHIVE_BLOCK_END: &str = "    # --- End Ren'Py Studio Archive Rules ---";

pub fn slugify_build_name(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_sep = false;
    for ch in raw.trim().chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() {
            out.push(lower);
            prev_sep = false;
        } else if (lower.is_whitespace() || lower == '-' || lower == '_') && !out.is_empty() && !prev_sep {
            out.push('_');
            prev_sep = true;
        }
    }
    let trimmed = out.trim_matches(|c| c == '_' || c == '-');
    if trimmed.is_empty() {
        "my_renpy_game".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn validate_build_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("빌드 이름(build.name)을 입력해 주세요.".to_string());
    }
    let mut chars = trimmed.chars();
    let first = chars.next().unwrap();
    if !first.is_ascii_alphanumeric() {
        return Err("build.name은 영문 또는 숫자로 시작해야 합니다.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("build.name은 영문, 숫자, 밑줄(_), 하이픈(-)만 사용할 수 있습니다 (공백·한글·콜론 불가).".to_string());
    }
    Ok(())
}

/// Windows device names (CON, NUL, COM1, ...) are reserved regardless of case or extension.
pub fn is_windows_reserved_name(segment: &str) -> bool {
    let stem = segment
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    stem.strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|n| matches!(n.as_bytes(), [b'1'..=b'9']))
}

/// For paths about to be created. Existing files with such names (possible off Windows) stay usable.
pub fn check_new_rel_path(rel_path: &str) -> Result<(), String> {
    match rel_path.split('/').find(|seg| is_windows_reserved_name(seg)) {
        Some(seg) => Err(format!("Windows 예약 이름은 사용할 수 없습니다: {seg}")),
        None => Ok(()),
    }
}

pub fn validate_folder_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("프로젝트 폴더 이름을 입력해 주세요.".to_string());
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err("폴더 이름에 '..' 또는 '.'을 사용할 수 없습니다.".to_string());
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
    {
        return Err("폴더 이름에 사용할 수 없는 문자가 포함되어 있습니다.".to_string());
    }
    if is_windows_reserved_name(trimmed) {
        return Err(format!("Windows 예약 이름은 폴더 이름으로 사용할 수 없습니다: {trimmed}"));
    }
    Ok(())
}

pub fn escape_renpy_string(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\r', "")
        .replace('\n', "\\n")
}

/// Escapes user text shown inside dialogue, where `[` starts interpolation and `{` a text tag.
fn escape_renpy_dialogue(s: &str) -> String {
    escape_renpy_string(s).replace('[', "[[").replace('{', "{{")
}

pub fn escape_triple_quoted(s: &str) -> String {
    let mut out = s
        .replace('\\', "\\\\")
        .replace("\"\"\"", "\\\"\\\"\\\"")
        .replace('\r', "");
    if out.ends_with('"') {
        let mut trailing_quotes = 0usize;
        for b in out.bytes().rev() {
            if b == b'"' {
                trailing_quotes += 1;
            } else {
                break;
            }
        }
        let prefix_len = out.len() - trailing_quotes;
        let prefix = out[..prefix_len].to_string();
        out = format!("{prefix}{}", "\\\"".repeat(trailing_quotes));
    }
    out
}

pub fn validate_hex_color(raw: &str) -> String {
    let trimmed = raw.trim().trim_start_matches('#');
    if trimmed.len() == 6 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("#{}", trimmed.to_lowercase())
    } else if trimmed.len() == 3 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        let mut expanded = String::with_capacity(7);
        expanded.push('#');
        for c in trimmed.chars() {
            let lc = c.to_ascii_lowercase();
            expanded.push(lc);
            expanded.push(lc);
        }
        expanded
    } else {
        "#3b82f6".to_string()
    }
}

fn parse_hex_rgb(hex: &str) -> (u8, u8, u8) {
    let h = validate_hex_color(hex);
    let r = u8::from_str_radix(&h[1..3], 16).unwrap_or(0x3b);
    let g = u8::from_str_radix(&h[3..5], 16).unwrap_or(0x82);
    let b = u8::from_str_radix(&h[5..7], 16).unwrap_or(0xf6);
    (r, g, b)
}

fn mix_hex(hex: &str, target: (u8, u8, u8), factor: f64) -> String {
    let (r, g, b) = parse_hex_rgb(hex);
    let mix = |a: u8, t: u8| -> u8 {
        ((a as f64) * (1.0 - factor) + (t as f64) * factor)
            .round()
            .clamp(0.0, 255.0) as u8
    };
    format!("#{:02x}{:02x}{:02x}", mix(r, target.0), mix(g, target.1), mix(b, target.2))
}

fn lighten_hex(hex: &str, factor: f64) -> String {
    mix_hex(hex, (255, 255, 255), factor)
}

fn darken_hex(hex: &str, factor: f64) -> String {
    mix_hex(hex, (10, 12, 18), factor)
}

fn py_bool(v: bool) -> &'static str {
    if v { "True" } else { "False" }
}

fn copy_dir_skip_menus(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("GUI 폴더 생성 실패: {e}"))?;
    for entry in WalkDir::new(src).into_iter().filter_map(|e| e.ok()) {
        let path = entry.path();
        let rel = path.strip_prefix(src).unwrap_or(path);
        if rel.as_os_str().is_empty() {
            continue;
        }
        let target = dst.join(rel);
        if entry.file_type().is_dir() {
            fs::create_dir_all(&target)
                .map_err(|e| format!("하위 폴더 생성 실패 ({}): {e}", target.display()))?;
        } else if entry.file_type().is_file() {
            let rel_slash = rel.to_string_lossy().replace('\\', "/").to_lowercase();
            if rel_slash == "main_menu.png" || rel_slash == "game_menu.png" {
                continue;
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("폴더 생성 실패 ({}): {e}", parent.display()))?;
            }
            fs::copy(path, &target)
                .map_err(|e| format!("GUI 리소스 복사 실패 ({}): {e}", rel_slash))?;
        }
    }
    Ok(())
}

fn generate_options_rpy(opts: &NewProjectOptions, has_custom_font: bool) -> String {
    let title = escape_renpy_string(opts.game_title.trim());
    let ver = escape_renpy_string(if opts.version.trim().is_empty() { "1.0" } else { opts.version.trim() });
    let build_name = opts.build_name.trim();
    let save_dir = format!("{build_name}-saves");
    let about = escape_triple_quoted(opts.about_text.trim());
    let need_sdk_font = !has_custom_font && matches!(opts.language.as_str(), "korean" | "japanese");

    let mut out = String::new();
    out.push_str("## Ren'Py Studio로 생성된 프로젝트 설정 파일입니다.\n\n");
    out.push_str(&format!("define config.name = _(\"{title}\")\n"));
    out.push_str("define gui.show_name = True\n");
    out.push_str(&format!("define config.version = \"{ver}\"\n\n"));
    out.push_str(&format!("define gui.about = _(\"\"\"{about}\"\"\")\n\n"));
    out.push_str(&format!("define build.name = \"{build_name}\"\n"));
    out.push_str(&format!("define build.version = \"{ver}\"\n\n"));
    out.push_str(&format!("define config.has_sound = {}\n", py_bool(opts.has_sound)));
    out.push_str(&format!("define config.has_music = {}\n", py_bool(opts.has_music)));
    out.push_str(&format!("define config.has_voice = {}\n\n", py_bool(opts.has_voice)));
    out.push_str("define config.enter_transition = dissolve\n");
    out.push_str("define config.exit_transition = dissolve\n");
    out.push_str("define config.after_load_transition = None\n");
    out.push_str("define config.end_game_transition = None\n\n");
    out.push_str("define config.window = \"auto\"\n");
    out.push_str("define config.window_show_transition = Dissolve(.2)\n");
    out.push_str("define config.window_hide_transition = Dissolve(.2)\n\n");
    out.push_str("default preferences.text_cps = 0\n");
    out.push_str("default preferences.afm_time = 15\n\n");
    out.push_str(&format!("define config.save_directory = \"{save_dir}\"\n"));
    out.push_str("define config.window_icon = \"gui/window_icon.png\"\n\n");
    out.push_str("init python:\n");
    if need_sdk_font {
        out.push_str("    import os\n");
        out.push_str("    if os.path.isdir(config.renpy_base + \"/sdk-fonts\"):\n");
        out.push_str("        config.searchpath.append(config.renpy_base + \"/sdk-fonts\")\n");
        out.push_str("        build.classify_renpy(\"sdk-fonts/**\", \"all\")\n");
        out.push_str("        build._sdk_fonts = True\n\n");
    }
    out.push_str("    build.classify('**~', None)\n");
    out.push_str("    build.classify('**.bak', None)\n");
    out.push_str("    build.classify('**/.**', None)\n");
    out.push_str("    build.classify('**/#**', None)\n");
    out.push_str("    build.classify('**/thumbs.db', None)\n\n");
    out.push_str("    build.documentation('*.html')\n");
    out.push_str("    build.documentation('*.txt')\n");
    out
}

fn replace_gui_define_line(content: &str, key: &str, new_rhs: &str) -> String {
    let prefix_define = format!("define {key} =");
    let nl = if content.contains("\r\n") { "\r\n" } else { "\n" };
    let mut found = false;
    let mut lines: Vec<String> = content
        .split('\n')
        .map(|raw| {
            let line = raw.trim_end_matches('\r');
            let trimmed = line.trim_start();
            if !found && trimmed.starts_with(&prefix_define) {
                found = true;
                let indent_len = line.len() - trimmed.len();
                format!("{}define {key} = {new_rhs}", &line[..indent_len])
            } else {
                line.to_string()
            }
        })
        .collect();
    if !found {
        lines.push(format!("define {key} = {new_rhs}"));
    }
    lines.join(nl)
}

fn patch_gui_init_size(content: &str, width: u32, height: u32) -> (String, bool) {
    let mut pos = 0usize;
    for raw in content.split_inclusive('\n') {
        let start = pos + (raw.len() - raw.trim_start().len());
        pos += raw.len();
        let Some(after) = raw.trim_start().strip_prefix("gui.init(") else {
            continue;
        };
        let Some(close) = after.find(')') else {
            continue;
        };
        // Keep any further arguments and whatever follows the call (e.g. a comment).
        let extra = after[..close]
            .splitn(3, ',')
            .nth(2)
            .map(|rest| format!(",{rest}"))
            .unwrap_or_default();
        let args_start = start + "gui.init(".len();
        return (
            format!(
                "{}{width}, {height}{extra}{}",
                &content[..args_start],
                &content[args_start + close..]
            ),
            true,
        );
    }
    (content.to_string(), false)
}

fn scale_gui_numeric_define(content: &str, key: &str, scale: f64) -> String {
    let prefix_define = format!("define {key} =");
    let nl = if content.contains("\r\n") { "\r\n" } else { "\n" };
    let lines: Vec<String> = content
        .split('\n')
        .map(|raw| {
            let line = raw.trim_end_matches('\r');
            let trimmed = line.trim_start();
            if trimmed.starts_with(&prefix_define) {
                let rhs = trimmed[prefix_define.len()..].trim();
                let rhs_no_comment = rhs.split('#').next().unwrap_or(rhs).trim();
                if let Ok(val) = rhs_no_comment.parse::<f64>() {
                    let scaled = (val * scale).round().max(1.0) as u32;
                    let indent_len = line.len() - trimmed.len();
                    return format!("{}define {key} = {scaled}", &line[..indent_len]);
                }
            }
            line.to_string()
        })
        .collect();
    lines.join(nl)
}

fn generate_gui_rpy(
    opts: &NewProjectOptions,
    bundled_gui_rpy: Option<&Path>,
    rel_font: Option<&str>,
) -> String {
    let accent = validate_hex_color(&opts.accent_color);
    let is_light = opts.theme_mode == "light";
    let hover = if is_light {
        darken_hex(&accent, 0.2)
    } else {
        lighten_hex(&accent, 0.3)
    };
    let muted = if is_light {
        lighten_hex(&accent, 0.65)
    } else {
        darken_hex(&accent, 0.6)
    };
    let hover_muted = if is_light {
        lighten_hex(&accent, 0.45)
    } else {
        darken_hex(&accent, 0.4)
    };
    let idle = if is_light { "#444c5c" } else { "#b0b8c8" };
    let idle_small = if is_light { "#6e7788" } else { "#9099aa" };
    let selected = if is_light { "#111827" } else { "#ffffff" };
    let text_color = if is_light { "#1a202c" } else { "#ffffff" };
    let main_bg = if is_light {
        "Solid(\"#f2f4f8\")"
    } else {
        "Solid(\"#151922\")"
    };
    let game_bg = if is_light {
        "Solid(\"#e6ebf2\")"
    } else {
        "Solid(\"#10141c\")"
    };
    let font_val = format!("\"{}\"", escape_renpy_string(rel_font.unwrap_or("DejaVuSans.ttf")));
    let need_sdk_cjk_guard = rel_font.is_none() && matches!(opts.language.as_str(), "korean" | "japanese");

    let mut content = if let Some(path) = bundled_gui_rpy.filter(|p| p.is_file()) {
        read_text_lossy(path).unwrap_or_default()
    } else {
        String::new()
    };

    if content.trim().is_empty() {
        content = format!(
            "init offset = -2\n\ninit python:\n    gui.init({}, {})\n\ndefine gui.accent_color = '{accent}'\ndefine gui.idle_color = '{idle}'\ndefine gui.idle_small_color = '{idle_small}'\ndefine gui.hover_color = '{hover}'\ndefine gui.selected_color = '{selected}'\ndefine gui.muted_color = '{muted}'\ndefine gui.hover_muted_color = '{hover_muted}'\ndefine gui.text_color = '{text_color}'\ndefine gui.interface_text_color = '{text_color}'\ndefine gui.text_font = {font_val}\ndefine gui.name_text_font = {font_val}\ndefine gui.interface_text_font = {font_val}\ndefine gui.main_menu_background = {main_bg}\ndefine gui.game_menu_background = {game_bg}\n",
            opts.resolution_width, opts.resolution_height
        );
    } else {
        let (patched, _) = patch_gui_init_size(&content, opts.resolution_width, opts.resolution_height);
        content = patched;
        content = replace_gui_define_line(&content, "gui.accent_color", &format!("'{accent}'"));
        content = replace_gui_define_line(&content, "gui.idle_color", &format!("'{idle}'"));
        content = replace_gui_define_line(&content, "gui.idle_small_color", &format!("'{idle_small}'"));
        content = replace_gui_define_line(&content, "gui.hover_color", &format!("'{hover}'"));
        content = replace_gui_define_line(&content, "gui.selected_color", &format!("'{selected}'"));
        content = replace_gui_define_line(&content, "gui.muted_color", &format!("'{muted}'"));
        content = replace_gui_define_line(&content, "gui.hover_muted_color", &format!("'{hover_muted}'"));
        content = replace_gui_define_line(&content, "gui.text_color", &format!("'{text_color}'"));
        content = replace_gui_define_line(&content, "gui.interface_text_color", &format!("'{text_color}'"));
        content = replace_gui_define_line(&content, "gui.text_font", &font_val);
        content = replace_gui_define_line(&content, "gui.name_text_font", &font_val);
        content = replace_gui_define_line(&content, "gui.interface_text_font", &font_val);
        content = replace_gui_define_line(&content, "gui.main_menu_background", main_bg);
        content = replace_gui_define_line(&content, "gui.game_menu_background", game_bg);

        if opts.resolution_width != 1280 {
            let scale = opts.resolution_width as f64 / 1280.0;
            for key in [
                "gui.text_size",
                "gui.name_text_size",
                "gui.interface_text_size",
                "gui.label_text_size",
                "gui.notify_text_size",
                "gui.title_text_size",
                "gui.textbox_height",
            ] {
                content = scale_gui_numeric_define(&content, key, scale);
            }
        }
    }

    if need_sdk_cjk_guard {
        content.push_str(
            "\n\ninit 1 python:\n    if renpy.loadable(\"SourceHanSansLite.ttf\"):\n        gui.system_font = gui.text_font = gui.name_text_font = gui.interface_text_font = gui.button_text_font = gui.choice_button_text_font = \"SourceHanSansLite.ttf\"\n",
        );
    }

    content
}

fn generate_starter_scripts(opts: &NewProjectOptions) -> Vec<(&'static str, String)> {
    let accent = validate_hex_color(&opts.accent_color);
    let title = escape_renpy_string(opts.game_title.trim());
    let spoken_title = escape_renpy_dialogue(opts.game_title.trim());

    match (opts.template.as_str(), opts.language.as_str()) {
        ("blank", "korean") => vec![(
            "script.rpy",
            format!(
                "# {title} — 메인 스크립트\n\nlabel start:\n    \"새 Ren'Py 프로젝트가 준비되었습니다.\"\n    return\n"
            ),
        )],
        ("blank", "japanese") => vec![(
            "script.rpy",
            format!(
                "# {title} — メインスクリプト\n\nlabel start:\n    \"新しい Ren'Py プロジェクトの準備ができました。\"\n    return\n"
            ),
        )],
        ("blank", _) => vec![(
            "script.rpy",
            format!(
                "# {title} — Main Script\n\nlabel start:\n    \"Your new Ren'Py project is ready.\"\n    return\n"
            ),
        )],
        ("multichapter", "korean") => vec![
            (
                "characters.rpy",
                format!(
                    "# 캐릭터 정의 파일\ndefine mc = Character(\"주인공\", color=\"{accent}\")\ndefine h = Character(\"아린\", color=\"#ffd166\")\n"
                ),
            ),
            (
                "script.rpy",
                format!(
                    "# {title} — 진입점\n\nlabel start:\n    \"새로운 이야기가 시작됩니다.\"\n    jump chapter1\n"
                ),
            ),
            (
                "chapter1.rpy",
                "# 1장 스크립트\n\nlabel chapter1:\n    mc \"오늘부터 이곳에서 새로운 장이 열린다.\"\n    h \"준비됐어? 같이 시작해 보자.\"\n\n    menu:\n        \"좋아, 출발하자!\":\n            h \"멋져! 그럼 첫 번째 장면을 채워 보자.\"\n        \"조금 더 둘러볼게.\":\n            mc \"에셋 폴더에 배경과 캐릭터 이미지를 넣으면 바로 미리 볼 수 있다.\"\n\n    return\n".to_string(),
            ),
        ],
        ("multichapter", "japanese") => vec![
            (
                "characters.rpy",
                format!(
                    "# キャラクター定義\ndefine mc = Character(\"主人公\", color=\"{accent}\")\ndefine h = Character(\"アリン\", color=\"#ffd166\")\n"
                ),
            ),
            (
                "script.rpy",
                format!(
                    "# {title} — エントリーポイント\n\nlabel start:\n    \"新しい物語が始まります。\"\n    jump chapter1\n"
                ),
            ),
            (
                "chapter1.rpy",
                "# 第1章\n\nlabel chapter1:\n    mc \"今日からここから新しい章が始まる。\"\n    h \"準備はいい？一緒に始めよう。\"\n\n    menu:\n        \"よし、出発しよう！\":\n            h \"いいね！最初のシーンを作ってみよう。\"\n        \"もう少し見てみる。\":\n            mc \"images/ フォルダに素材を入れるとすぐプレビューできる。\"\n\n    return\n".to_string(),
            ),
        ],
        ("multichapter", _) => vec![
            (
                "characters.rpy",
                format!(
                    "# Character definitions\ndefine mc = Character(\"Protagonist\", color=\"{accent}\")\ndefine h = Character(\"Arin\", color=\"#ffd166\")\n"
                ),
            ),
            (
                "script.rpy",
                format!(
                    "# {title} — Entry point\n\nlabel start:\n    \"A new story begins.\"\n    jump chapter1\n"
                ),
            ),
            (
                "chapter1.rpy",
                "# Chapter 1\n\nlabel chapter1:\n    mc \"Today marks the beginning of a new chapter.\"\n    h \"Ready to build your first scene together?\"\n\n    menu:\n        \"Let's get started!\":\n            h \"Awesome! Open the Script tab or Scenario Blocks to expand this scene.\"\n        \"Take a quick look around.\":\n            mc \"Drop backgrounds and sprites into images/ to preview them instantly.\"\n\n    return\n".to_string(),
            ),
        ],
        (_, "korean") => vec![(
            "script.rpy",
            format!(
                "# {title} — 비주얼 노벨 스타터\ndefine p = Character(\"나\", color=\"{accent}\")\ndefine a = Character(\"아린\", color=\"#ffd166\")\n\nlabel start:\n    \"여기는 {spoken_title}의 첫 번째 장면입니다.\"\n    a \"반가워! 왼쪽 탐색기에서 이미지나 오디오를 추가해 장면을 꾸며 봐.\"\n\n    menu:\n        \"이야기를 바로 시작한다\":\n            jump route_a\n        \"먼저 설정을 둘러본다\":\n            jump route_b\n\nlabel route_a:\n    p \"좋아, 첫 번째 분기로 이동했어.\"\n    a \"플로우차트 탭에서 분기 구조를 한눈에 확인할 수 있어.\"\n    return\n\nlabel route_b:\n    p \"상단 메뉴에서 프로젝트 설정과 내보내기 옵션을 열 수 있어.\"\n    a \"준비되면 언제든 게임을 실행해 봐!\"\n    return\n"
            ),
        )],
        (_, "japanese") => vec![(
            "script.rpy",
            format!(
                "# {title} — ビジュアルノベル スターター\ndefine p = Character(\"自分\", color=\"{accent}\")\ndefine a = Character(\"アリン\", color=\"#ffd166\")\n\nlabel start:\n    \"ここは {spoken_title} の最初のシーンです。\"\n    a \"こんにちは！左のエクスプローラーから画像や音声を追加してみよう。\"\n\n    menu:\n        \"物語をすぐ始める\":\n            jump route_a\n        \"まず設定を見る\":\n            jump route_b\n\nlabel route_a:\n    p \"よし、最初のルートに進んだ。\"\n    a \"フローチャートタブで分岐を確認できるよ。\"\n    return\n\nlabel route_b:\n    p \"上部メニューからプロジェクト設定と書き出しを開ける。\"\n    a \"準備ができたらゲームを実行してみよう！\"\n    return\n"
            ),
        )],
        (_, _) => vec![(
            "script.rpy",
            format!(
                "# {title} — Visual Novel Starter\ndefine p = Character(\"Me\", color=\"{accent}\")\ndefine a = Character(\"Arin\", color=\"#ffd166\")\n\nlabel start:\n    \"Welcome to the first scene of {spoken_title}.\"\n    a \"Hello! Add images and audio from the Explorer to bring your story to life.\"\n\n    menu:\n        \"Jump straight into the story\":\n            jump route_a\n        \"Explore project settings first\":\n            jump route_b\n\nlabel route_a:\n    p \"Great, we took the first branch.\"\n    a \"Open the Flowchart tab anytime to visualize your story branches.\"\n    return\n\nlabel route_b:\n    p \"You can edit options.rpy or export builds from the File menu.\"\n    a \"Hit Run whenever you are ready to playtest!\"\n    return\n"
            ),
        )],
    }
}

pub fn scaffold_new_project(
    opts: &NewProjectOptions,
    bundled_sample_dir: Option<&Path>,
) -> Result<ProjectIndex, String> {
    let parent = strip_windows_verbatim_prefix(Path::new(opts.parent_dir.trim()));
    if !parent.is_dir() {
        return Err(format!("저장 위치 폴더가 존재하지 않습니다: {}", parent.display()));
    }
    validate_folder_name(&opts.folder_name)?;
    validate_build_name(&opts.build_name)?;
    if opts.game_title.trim().is_empty() {
        return Err("게임 제목을 입력해 주세요.".to_string());
    }
    if !(320..=7680).contains(&opts.resolution_width)
        || !(240..=4320).contains(&opts.resolution_height)
    {
        return Err("해상도는 320×240 ~ 7680×4320 범위여야 합니다.".to_string());
    }

    let mut pending_font: Option<(PathBuf, String)> = None;
    if let Some(raw_font) = opts.custom_font_path.as_deref() {
        let trimmed = raw_font.trim();
        if !trimmed.is_empty() {
            let src_font = strip_windows_verbatim_prefix(Path::new(trimmed));
            if !src_font.is_file() {
                return Err(format!("지정한 폰트 파일을 찾을 수 없습니다: {}", src_font.display()));
            }
            let ext = src_font
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_lowercase())
                .unwrap_or_default();
            if !matches!(ext.as_str(), "ttf" | "otf" | "ttc") {
                return Err("폰트는 .ttf, .otf, .ttc 형식만 지원합니다.".to_string());
            }
            let fname = src_font
                .file_name()
                .and_then(|s| s.to_str())
                .ok_or_else(|| "폰트 파일 이름을 읽을 수 없습니다.".to_string())?
                .to_string();
            pending_font = Some((src_font, fname));
        }
    }

    let target = parent.join(opts.folder_name.trim());
    if target.exists() {
        let non_empty = fs::read_dir(&target)
            .map(|mut it| it.next().is_some())
            .unwrap_or(true);
        if non_empty {
            return Err(format!(
                "대상 폴더가 이미 존재하며 비어 있지 않습니다: {}",
                target.display()
            ));
        }
    }

    let game_dir = target.join("game");
    for sub in ["", "images", "audio", "gui", "fonts", "tl"] {
        let d = if sub.is_empty() {
            game_dir.clone()
        } else {
            game_dir.join(sub)
        };
        fs::create_dir_all(&d)
            .map_err(|e| format!("프로젝트 디렉터리 생성 실패 ({}): {e}", d.display()))?;
    }

    if let Some(sample_root) = bundled_sample_dir {
        let sample_gui = sample_root.join("game").join("gui");
        if sample_gui.is_dir() {
            copy_dir_skip_menus(&sample_gui, &game_dir.join("gui"))?;
        }
        let sample_screens = sample_root.join("game").join("screens.rpy");
        if sample_screens.is_file() {
            fs::copy(&sample_screens, game_dir.join("screens.rpy"))
                .map_err(|e| format!("screens.rpy 복사 실패: {e}"))?;
        }
        if opts.language == "korean" {
            let tl_src = sample_root.join("game").join("tl").join("korean");
            if tl_src.is_dir() {
                let tl_none = game_dir.join("tl").join("None");
                fs::create_dir_all(&tl_none)
                    .map_err(|e| format!("tl/None 폴더 생성 실패: {e}"))?;
                for fname in ["common.rpy", "screens.rpy"] {
                    let src_file = tl_src.join(fname);
                    if src_file.is_file() {
                        let text = read_text_lossy(&src_file)?;
                        let converted = text.replace(
                            "translate korean strings:",
                            "translate None strings:",
                        );
                        fs::write(tl_none.join(fname), converted)
                            .map_err(|e| format!("한국어 UI 번역 파일 쓰기 실패 ({fname}): {e}"))?;
                    }
                }
            }
        }
    }

    let mut rel_font: Option<String> = None;
    if let Some((src_font, fname)) = pending_font {
        fs::copy(&src_font, game_dir.join("fonts").join(&fname))
            .map_err(|e| format!("폰트 파일 복사 실패: {e}"))?;
        rel_font = Some(format!("fonts/{fname}"));
    }

    let options_rpy = generate_options_rpy(opts, rel_font.is_some());
    fs::write(game_dir.join("options.rpy"), options_rpy)
        .map_err(|e| format!("options.rpy 생성 실패: {e}"))?;

    let bundled_gui_rpy = bundled_sample_dir.map(|s| s.join("game").join("gui.rpy"));
    let gui_rpy = generate_gui_rpy(opts, bundled_gui_rpy.as_deref(), rel_font.as_deref());
    fs::write(game_dir.join("gui.rpy"), gui_rpy)
        .map_err(|e| format!("gui.rpy 생성 실패: {e}"))?;

    for (rel, body) in generate_starter_scripts(opts) {
        fs::write(game_dir.join(rel), body)
            .map_err(|e| format!("스크립트 생성 실패 ({rel}): {e}"))?;
    }

    let project_json = serde_json::json!({
        "display_name": opts.game_title.trim(),
        "packages": ["pc", "mac", "linux", "market"],
        "add_from": true,
        "force_recompile": true,
        "build_update": false
    });
    fs::write(
        target.join("project.json"),
        serde_json::to_string_pretty(&project_json).unwrap_or_default(),
    )
    .map_err(|e| format!("project.json 생성 실패: {e}"))?;

    scan_project(&target)
}

fn unescape_py_linear(inner: &str) -> String {
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            match chars.next() {
                Some('n') => out.push('\n'),
                Some('r') => out.push('\r'),
                Some('t') => out.push('\t'),
                Some('"') => out.push('"'),
                Some('\'') => out.push('\''),
                Some('\\') => out.push('\\'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            }
        } else {
            out.push(ch);
        }
    }
    out
}

/// Byte range of the value in the last `define <key> = <value>` statement.
struct DefineValue {
    start: usize,
    end: usize,
}

/// Follows quotes and brackets from `from` to the end of the logical statement. Returns the end of
/// its code (without trailing comment or spaces) and the offset of the newline that ends it.
fn logical_statement_end(content: &str, from: usize) -> (usize, usize) {
    let bytes = content.as_bytes();
    let trimmed_end = |end: usize| from + content[from..end].trim_end().len();
    let mut quote: Option<(u8, bool)> = None;
    let mut depth = 0usize;
    let mut i = from;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some((q, triple)) = quote {
            if b == b'\\' {
                i += 2;
                continue;
            }
            if b == q && !triple {
                quote = None;
            } else if b == q && bytes[i..].starts_with(&[q, q, q]) {
                quote = None;
                i += 2;
            }
            i += 1;
            continue;
        }
        match b {
            b'"' | b'\'' => {
                let triple = bytes[i..].starts_with(&[b, b, b]);
                quote = Some((b, triple));
                if triple {
                    i += 2;
                }
            }
            b'(' | b'[' | b'{' => depth += 1,
            b')' | b']' | b'}' => depth = depth.saturating_sub(1),
            b'\\' if bytes[i + 1..].starts_with(b"\r\n") => i += 2,
            b'\\' if bytes[i + 1..].starts_with(b"\n") => i += 1,
            b'#' => {
                let newline = content[i..].find('\n').map_or(bytes.len(), |n| i + n);
                if depth == 0 {
                    return (trimmed_end(i), newline);
                }
                i = newline;
                continue;
            }
            b'\n' if depth == 0 => return (trimmed_end(i), i),
            _ => {}
        }
        i += 1;
    }
    if quote.is_none() && depth == 0 {
        return (trimmed_end(bytes.len()), bytes.len());
    }
    // Unterminated string or bracket: treat only this line as the statement.
    let newline = content[from..].find('\n').map_or(bytes.len(), |n| from + n);
    let code = crate::parser::strip_inline_comment(&content[from..newline]);
    (from + code.trim_end().len(), newline)
}

fn skip_inline_space(content: &str, from: usize) -> usize {
    let rest = &content[from..];
    from + (rest.len() - rest.trim_start_matches([' ', '\t']).len())
}

/// Offset of the value when a `define <key> =` statement starts at `from`.
fn define_value_start(content: &str, from: usize, key: &str) -> Option<usize> {
    let after_kw = from + content[from..].strip_prefix("define").map(|_| "define".len())?;
    let key_start = skip_inline_space(content, after_kw);
    if key_start == after_kw || !content[key_start..].starts_with(key) {
        return None;
    }
    let eq = skip_inline_space(content, key_start + key.len());
    content[eq..].starts_with('=').then(|| skip_inline_space(content, eq + 1))
}

/// Finds the define that is in effect: a later definition of the same key overrides earlier ones.
fn find_define(content: &str, key: &str) -> Option<DefineValue> {
    let mut found = None;
    let mut pos = 0usize;
    while pos < content.len() {
        let start = skip_inline_space(content, pos);
        let value_start = define_value_start(content, start, key);
        let (code_end, stmt_end) = logical_statement_end(content, value_start.unwrap_or(start));
        if let Some(start) = value_start {
            found = Some(DefineValue { start, end: code_end });
        }
        pos = stmt_end + 1;
    }
    found
}

pub(crate) fn unquote_py_str(raw: &str) -> String {
    let mut s = raw.trim();
    if let Some(inner) = s.strip_prefix("_p(").and_then(|x| x.strip_suffix(')')) {
        // `_p` ignores the blank edges its template puts around the paragraphs.
        return unquote_py_str(inner).trim().to_string();
    }
    if let Some(inner) = s.strip_prefix("_(").and_then(|x| x.strip_suffix(')')) {
        s = inner.trim();
    }
    if let Some(inner) = s.strip_prefix("\"\"\"").and_then(|x| x.strip_suffix("\"\"\"")) {
        return unescape_py_linear(inner);
    }
    if let Some(inner) = s.strip_prefix("'''").and_then(|x| x.strip_suffix("'''")) {
        return unescape_py_linear(inner);
    }
    if (s.starts_with('"') && s.ends_with('"') && s.len() >= 2)
        || (s.starts_with('\'') && s.ends_with('\'') && s.len() >= 2)
    {
        return unescape_py_linear(&s[1..s.len() - 1]);
    }
    s.to_string()
}

pub(crate) fn extract_define_rhs(content: &str, key: &str) -> Option<String> {
    find_define(content, key).map(|v| content[v.start..v.end].replace("\r\n", "\n"))
}

pub(crate) fn extract_gui_init_size(gui_content: &str) -> (u32, u32) {
    for raw in gui_content.split('\n') {
        let trimmed = raw.trim_end_matches('\r').trim();
        if trimmed.starts_with('#') {
            continue;
        }
        if let Some(after) = trimmed.strip_prefix("gui.init(") {
            if let Some(args) = after.split(')').next() {
                let nums: Vec<u32> = args
                    .split(',')
                    .filter_map(|p| p.trim().parse::<u32>().ok())
                    .collect();
                if nums.len() >= 2 && nums[0] > 0 && nums[1] > 0 {
                    return (nums[0], nums[1]);
                }
            }
        }
    }
    (1280, 720)
}

fn has_active_archive_rule(options_content: &str, patterns: &[&str]) -> bool {
    options_content.split('\n').any(|raw| {
        let trimmed = raw.trim_end_matches('\r').trim();
        if trimmed.starts_with('#') {
            return false;
        }
        if !trimmed.starts_with("build.classify(") || !trimmed.contains("archive") {
            return false;
        }
        let lower = trimmed.to_lowercase();
        patterns.iter().any(|p| lower.contains(&p.to_lowercase()))
    })
}

fn non_utf8_message(name: &str) -> String {
    format!("game/{name} 파일이 UTF-8 인코딩이 아니어서 저장할 수 없습니다. UTF-8로 변환한 뒤 다시 시도해 주세요.")
}

/// Reads a script that is about to be rewritten, refusing files a lossy decode would corrupt.
pub(crate) fn read_text_for_rewrite(path: &Path, name: &str) -> Result<ReadTextResult, String> {
    let file = read_text_checked(path)?;
    if file.had_invalid_utf8 {
        return Err(non_utf8_message(name));
    }
    Ok(file)
}

/// Saves edited script text atomically, keeping the BOM. Edits leave untouched line endings as is.
pub(crate) fn write_rewritten_text(path: &Path, content: &str, has_bom: bool) -> Result<(), String> {
    if has_bom {
        write_text_atomic(path, &format!("\u{feff}{content}"))
    } else {
        write_text_atomic(path, content)
    }
}

/// Refuses a write/delete target that a symlink leads outside the project. `game/` itself may be a
/// link, as for script saving, so its real folder counts as inside. Returns the path to use: links that
/// stay inside are resolved so an atomic replace updates the linked file, not the link.
pub(crate) fn resolve_write_target(root: &Path, target: &Path) -> Result<PathBuf, String> {
    let refused = || {
        format!(
            "프로젝트 폴더 밖을 가리키는 링크에는 쓸 수 없습니다: {}",
            target.display()
        )
    };
    let root_canon = root
        .canonicalize()
        .map_err(|e| format!("프로젝트 경로 확인 실패: {e}"))?;
    let existing = target
        .ancestors()
        .find(|p| p.symlink_metadata().is_ok())
        .ok_or_else(refused)?;
    // A dangling link has metadata but no canonical path, so it is refused here too.
    let canon = existing.canonicalize().map_err(|_| refused())?;
    let in_game_dir = || {
        root.join("game")
            .canonicalize()
            .is_ok_and(|game_canon| canon.starts_with(game_canon))
    };
    if !canon.starts_with(&root_canon) && !in_game_dir() {
        return Err(refused());
    }
    if existing == target && target.is_symlink() {
        return Ok(strip_windows_verbatim_prefix(&canon));
    }
    Ok(target.to_path_buf())
}

pub fn read_project_build_config(project_root: &Path) -> Result<ProjectBuildConfig, String> {
    let (root, game_dir) = resolve_game_dir(project_root)?;
    let options_path = game_dir.join("options.rpy");
    let gui_path = game_dir.join("gui.rpy");
    let has_options_rpy = options_path.is_file();
    let has_gui_rpy = gui_path.is_file();
    let has_android_config = root.join("android.json").is_file();

    let options_file = has_options_rpy
        .then(|| read_text_checked(&options_path))
        .transpose()?;
    let gui_file = has_gui_rpy.then(|| read_text_checked(&gui_path)).transpose()?;
    let non_utf8: Vec<&str> = [("options.rpy", &options_file), ("gui.rpy", &gui_file)]
        .into_iter()
        .filter(|(_, file)| file.as_ref().is_some_and(|f| f.had_invalid_utf8))
        .map(|(name, _)| name)
        .collect();
    let options_content = options_file.as_ref().map(|f| f.content.as_str()).unwrap_or("");
    let gui_content = gui_file.as_ref().map(|f| f.content.as_str()).unwrap_or("");

    let folder_fallback = root
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("My Ren'Py Game")
        .to_string();

    let game_title = extract_define_rhs(options_content, "config.name")
        .map(|s| unquote_py_str(&s))
        .unwrap_or_else(|| folder_fallback.clone());
    let build_name = extract_define_rhs(options_content, "build.name")
        .map(|s| unquote_py_str(&s))
        .unwrap_or_else(|| slugify_build_name(&folder_fallback));
    let version = extract_define_rhs(options_content, "config.version")
        .or_else(|| extract_define_rhs(options_content, "build.version"))
        .map(|s| unquote_py_str(&s))
        .unwrap_or_else(|| "1.0".to_string());
    let save_directory = extract_define_rhs(options_content, "config.save_directory")
        .map(|s| unquote_py_str(&s))
        .unwrap_or_else(|| format!("{}-saves", slugify_build_name(&build_name)));
    let about_text = extract_define_rhs(options_content, "gui.about")
        .map(|s| unquote_py_str(&s))
        .unwrap_or_default();

    let parse_bool = |key: &str, default_val: bool| -> bool {
        match extract_define_rhs(options_content, key).as_deref().map(str::trim) {
            Some("True") => true,
            Some("False") => false,
            _ => default_val,
        }
    };

    let has_sound = parse_bool("config.has_sound", true);
    let has_music = parse_bool("config.has_music", true);
    let has_voice = parse_bool("config.has_voice", false);
    let archive_images = has_active_archive_rule(options_content, &[".png", ".jpg", ".webp"]);
    let archive_audio = has_active_archive_rule(options_content, &[".ogg", ".opus", ".mp3", ".wav"]);
    let archive_scripts = has_active_archive_rule(options_content, &[".rpyc", ".rpy"]);
    let (resolution_width, resolution_height) = extract_gui_init_size(gui_content);

    let mut validation_warnings = Vec::new();
    if !has_options_rpy {
        validation_warnings.push("game/options.rpy 파일이 없습니다. 저장하면 새로 생성됩니다.".to_string());
    }
    for name in non_utf8 {
        validation_warnings.push(non_utf8_message(name));
    }
    if let Err(err) = validate_build_name(&build_name) {
        validation_warnings.push(err);
    }
    if let Ok(index) = scan_project(&root) {
        let has_start = index
            .scripts
            .iter()
            .filter(|s| !s.rel_path.starts_with("tl/"))
            .any(|s| s.labels.iter().any(|l| l.name == "start"));
        if !has_start {
            validation_warnings.push("프로젝트에 진입 라벨(label start:)이 없습니다.".to_string());
        }
    }

    Ok(ProjectBuildConfig {
        game_title,
        build_name,
        version,
        save_directory,
        about_text,
        has_sound,
        has_music,
        has_voice,
        archive_images,
        archive_audio,
        archive_scripts,
        resolution_width,
        resolution_height,
        has_options_rpy,
        has_gui_rpy,
        has_android_config,
        validation_warnings,
    })
}

pub(crate) fn upsert_define(content: &str, key: &str, new_rhs: &str) -> String {
    let nl = if content.contains("\r\n") { "\r\n" } else { "\n" };
    let rhs = new_rhs.replace("\r\n", "\n").replace('\n', nl);
    if let Some(v) = find_define(content, key) {
        // Only the value is replaced: indentation, trailing comment and line endings stay.
        return format!("{}{rhs}{}", &content[..v.start], &content[v.end..]);
    }

    let mut out = content.to_string();
    let last_line = content.rsplit('\n').next().unwrap_or("");
    if !last_line.trim().is_empty() {
        out.push_str(nl);
    }
    if !out.is_empty() {
        out.push_str(nl);
    }
    out.push_str(&format!("define {key} = {rhs}"));
    out
}

fn upsert_archive_rules(content: &str, cfg: &ProjectBuildConfig) -> String {
    let nl = if content.contains("\r\n") { "\r\n" } else { "\n" };

    // Remove existing managed block if present.
    let mut stripped_lines: Vec<String> = Vec::new();
    let mut skipping = false;
    for raw in content.split('\n') {
        let line = raw.trim_end_matches('\r');
        if line.trim() == ARCHIVE_BLOCK_START.trim() {
            skipping = true;
            continue;
        }
        if skipping {
            if line.trim() == ARCHIVE_BLOCK_END.trim() {
                skipping = false;
            }
            continue;
        }
        stripped_lines.push(line.to_string());
    }

    let mut rule_lines: Vec<&str> = Vec::new();
    if cfg.archive_images {
        rule_lines.push("    build.classify('game/**.png', 'archive')");
        rule_lines.push("    build.classify('game/**.jpg', 'archive')");
        rule_lines.push("    build.classify('game/**.jpeg', 'archive')");
        rule_lines.push("    build.classify('game/**.webp', 'archive')");
    }
    if cfg.archive_audio {
        rule_lines.push("    build.classify('game/**.ogg', 'archive')");
        rule_lines.push("    build.classify('game/**.opus', 'archive')");
        rule_lines.push("    build.classify('game/**.mp3', 'archive')");
        rule_lines.push("    build.classify('game/**.wav', 'archive')");
    }
    if cfg.archive_scripts {
        rule_lines.push("    build.classify('game/**.rpyc', 'archive')");
    }

    if rule_lines.is_empty() {
        return stripped_lines.join(nl);
    }

    let mut managed = vec![ARCHIVE_BLOCK_START.to_string()];
    for r in rule_lines {
        managed.push(r.to_string());
    }
    managed.push(ARCHIVE_BLOCK_END.to_string());

    // Insert at end of an existing top-level `init python:` block if found, otherwise append new one.
    if let Some(init_idx) = stripped_lines
        .iter()
        .position(|l| l.trim() == "init python:" && !l.starts_with(' '))
    {
        let mut insert_at = init_idx + 1;
        while insert_at < stripped_lines.len() {
            let l = &stripped_lines[insert_at];
            if l.trim().is_empty() || l.starts_with(' ') || l.starts_with('\t') {
                insert_at += 1;
            } else {
                break;
            }
        }
        // Keep trailing blank lines outside the block
        while insert_at > init_idx + 1 && stripped_lines[insert_at - 1].trim().is_empty() {
            insert_at -= 1;
        }
        for (offset, m) in managed.into_iter().enumerate() {
            stripped_lines.insert(insert_at + offset, m);
        }
        stripped_lines.join(nl)
    } else {
        stripped_lines.push(String::new());
        stripped_lines.push("init python:".to_string());
        stripped_lines.extend(managed);
        stripped_lines.join(nl)
    }
}

pub fn update_project_build_config(
    project_root: &Path,
    cfg: &ProjectBuildConfig,
) -> Result<ProjectBuildConfig, String> {
    validate_build_name(&cfg.build_name)?;
    let (root, game_dir) = resolve_game_dir(project_root)?;

    // Check both files before writing either one.
    let options_path = resolve_write_target(&root, &game_dir.join("options.rpy"))?;
    let gui_path = resolve_write_target(&root, &game_dir.join("gui.rpy"))?;
    let options_file = options_path
        .is_file()
        .then(|| read_text_for_rewrite(&options_path, "options.rpy"))
        .transpose()?;
    let gui_file = gui_path
        .is_file()
        .then(|| read_text_for_rewrite(&gui_path, "gui.rpy"))
        .transpose()?;

    let current = read_project_build_config(&root)?;
    let mut content = match &options_file {
        Some(f) => f.content.clone(),
        None => "## Ren'Py Studio로 생성된 options.rpy\n\n".to_string(),
    };

    // Unchanged fields keep their original code; missing ones are filled in.
    let mut set = |key: &str, changed: bool, rhs: String| {
        if changed || find_define(&content, key).is_none() {
            content = upsert_define(&content, key, &rhs);
        }
    };
    let quoted = |v: &str| format!("\"{}\"", escape_renpy_string(v.trim()));
    let differs = |a: &str, b: &str| a.replace("\r\n", "\n").trim() != b.replace("\r\n", "\n").trim();

    set(
        "config.name",
        differs(&cfg.game_title, &current.game_title),
        format!("_({})", quoted(&cfg.game_title)),
    );
    set(
        "build.name",
        differs(&cfg.build_name, &current.build_name),
        quoted(&cfg.build_name),
    );
    let version_changed = differs(&cfg.version, &current.version);
    set("config.version", version_changed, quoted(&cfg.version));
    set("build.version", version_changed, quoted(&cfg.version));
    if !cfg.save_directory.trim().is_empty() {
        set(
            "config.save_directory",
            differs(&cfg.save_directory, &current.save_directory),
            quoted(&cfg.save_directory),
        );
    }
    let about = escape_triple_quoted(cfg.about_text.trim());
    let about_is_paragraphs = options_file
        .as_ref()
        .and_then(|f| extract_define_rhs(&f.content, "gui.about"))
        .is_some_and(|rhs| rhs.starts_with("_p("));
    set(
        "gui.about",
        differs(&cfg.about_text, &current.about_text),
        if about_is_paragraphs {
            format!("_p(\"\"\"\n{about}\n\"\"\")")
        } else {
            format!("_(\"\"\"{about}\"\"\")")
        },
    );
    set("config.has_sound", cfg.has_sound != current.has_sound, py_bool(cfg.has_sound).to_string());
    set("config.has_music", cfg.has_music != current.has_music, py_bool(cfg.has_music).to_string());
    set("config.has_voice", cfg.has_voice != current.has_voice, py_bool(cfg.has_voice).to_string());
    if cfg.archive_images != current.archive_images
        || cfg.archive_audio != current.archive_audio
        || cfg.archive_scripts != current.archive_scripts
    {
        content = upsert_archive_rules(&content, cfg);
    }

    if options_file.as_ref().is_none_or(|f| f.content != content) {
        let has_bom = options_file.as_ref().is_some_and(|f| f.has_bom);
        write_rewritten_text(&options_path, &content, has_bom)
            .map_err(|e| format!("options.rpy 저장 실패: {e}"))?;
    }

    let resolution_changed = cfg.resolution_width != current.resolution_width
        || cfg.resolution_height != current.resolution_height;
    if let Some(gui) = gui_file.filter(|_| {
        resolution_changed
            && (320..=7680).contains(&cfg.resolution_width)
            && (240..=4320).contains(&cfg.resolution_height)
    }) {
        let (patched, changed) =
            patch_gui_init_size(&gui.content, cfg.resolution_width, cfg.resolution_height);
        if changed {
            write_rewritten_text(&gui_path, &patched, gui.has_bom)
                .map_err(|e| format!("gui.rpy 저장 실패: {e}"))?;
        }
    }

    read_project_build_config(&root)
}
