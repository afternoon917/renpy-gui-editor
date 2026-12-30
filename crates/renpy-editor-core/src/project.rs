use std::fs;
use std::path::{Path, PathBuf};

use unicode_normalization::UnicodeNormalization;
use walkdir::WalkDir;

use crate::model::{AudioAsset, BlockKind, CharacterDef, ImageAsset, LabelRef, ProjectIndex, ScriptSummary};
use crate::parser::{parse_quoted_string, parse_script};

/// Strip Windows extended-length verbatim path prefixes (`\\?\` and `\\?\UNC\`)
/// produced by `std::fs::canonicalize()` so external tools like Ren'Py can safely
/// join paths using `/` without triggering `os.path.exists() == False`.
pub fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = raw.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    path.to_path_buf()
}

pub fn resolve_game_dir(root_path: &Path) -> Result<(PathBuf, PathBuf), String> {
    let root_path = strip_windows_verbatim_prefix(root_path);
    if !root_path.is_dir() {
        return Err(format!("디렉터리가 존재하지 않습니다: {}", root_path.display()));
    }
    let game_candidate = root_path.join("game");
    if game_candidate.is_dir() {
        return Ok((root_path, game_candidate));
    }
    if root_path.file_name().and_then(|s| s.to_str()) == Some("game") && root_path.is_dir() {
        let parent = root_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        return Ok((parent, root_path));
    }
    // Fallback: treat root itself as game dir if it contains .rpy files directly
    Ok((root_path.clone(), root_path))
}

fn is_hidden_or_ignored(entry: &walkdir::DirEntry, game_dir: &Path) -> bool {
    if entry.path() == game_dir {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    if name.starts_with('.') {
        return true;
    }
    if entry.file_type().is_dir() {
        return matches!(name.as_ref(), "cache" | "saves" | "__pycache__");
    }
    false
}

fn to_rel_slash(base: &Path, full: &Path) -> String {
    full.strip_prefix(base)
        .unwrap_or(full)
        .to_string_lossy()
        .replace('\\', "/")
}

pub fn normalize_spec(s: &str) -> String {
    s.trim()
        .nfc()
        .collect::<String>()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Derive Ren'Py automatic image spec from a path relative to `game/`.
/// Example: `images/bg classroom.png` -> `("bg classroom", "bg", ["classroom"])`
/// Example: `images/eileen/happy.png` -> `("eileen happy", "eileen", ["happy"])`
pub fn derive_image_spec(rel_path: &str) -> (String, String, Vec<String>) {
    let stripped = if rel_path.len() >= 7 && rel_path[..7].eq_ignore_ascii_case("images/") {
        &rel_path[7..]
    } else {
        rel_path
    };
    let no_ext = match stripped.rfind('.') {
        Some(idx) => &stripped[..idx],
        None => stripped,
    };
    let normalized = no_ext
        .nfc()
        .collect::<String>()
        .to_lowercase()
        .replace(['/', '_', '-'], " ");
    let parts: Vec<String> = normalized
        .split_whitespace()
        .map(|s| s.to_string())
        .collect();
    if parts.is_empty() {
        return ("image".to_string(), "image".to_string(), Vec::new());
    }
    let spec = parts.join(" ");
    let tag = parts[0].clone();
    let attrs = parts[1..].to_vec();
    (spec, tag, attrs)
}

pub fn content_hash_bytes(bytes: &[u8]) -> String {
    const FNV_OFFSET_1: u64 = 0xcbf29ce484222325;
    const FNV_OFFSET_2: u64 = 0x84222325cbf29ce4;
    const FNV_PRIME: u64 = 0x100000001b3;
    let mut h1 = FNV_OFFSET_1;
    for &b in bytes {
        h1 ^= b as u64;
        h1 = h1.wrapping_mul(FNV_PRIME);
    }
    let mut h2 = FNV_OFFSET_2;
    for &b in bytes.iter().rev() {
        h2 ^= b as u64;
        h2 = h2.wrapping_mul(FNV_PRIME);
    }
    format!("{h1:016x}{h2:016x}-{:x}", bytes.len())
}

pub fn detect_line_ending(text: &str) -> &'static str {
    let bytes = text.as_bytes();
    let mut crlf = 0usize;
    let mut lf = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'\r' && i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
            crlf += 1;
            i += 2;
            continue;
        }
        if bytes[i] == b'\n' {
            lf += 1;
        }
        i += 1;
    }
    if crlf > 0 && crlf >= lf {
        "crlf"
    } else {
        "lf"
    }
}

pub fn format_text_for_disk(content: &str, line_ending: &str, has_bom: bool) -> String {
    let stripped = content.strip_prefix('\u{feff}').unwrap_or(content);
    let normalized = stripped.replace("\r\n", "\n").replace('\r', "\n");
    let with_le = if line_ending.eq_ignore_ascii_case("crlf") {
        normalized.replace('\n', "\r\n")
    } else {
        normalized
    };
    if has_bom {
        let mut out = String::with_capacity(3 + with_le.len());
        out.push('\u{feff}');
        out.push_str(&with_le);
        out
    } else {
        with_le
    }
}

#[derive(Debug, Clone)]
pub struct ReadTextResult {
    pub content: String,
    pub had_invalid_utf8: bool,
    pub has_bom: bool,
    pub line_ending: String,
    pub content_hash: String,
}

pub fn read_text_checked(path: &Path) -> Result<ReadTextResult, String> {
    let bytes = fs::read(path)
        .map_err(|e| format!("파일을 읽을 수 없습니다 ({}): {e}", path.display()))?;
    let content_hash = content_hash_bytes(&bytes);
    let (raw, had_invalid_utf8) = match String::from_utf8(bytes) {
        Ok(s) => (s, false),
        Err(e) => (String::from_utf8_lossy(e.as_bytes()).into_owned(), true),
    };
    let has_bom = raw.starts_with('\u{feff}');
    // Strip UTF-8 BOM if present
    let content = raw.strip_prefix('\u{feff}').unwrap_or(&raw).to_string();
    let line_ending = detect_line_ending(&content).to_string();
    Ok(ReadTextResult {
        content,
        had_invalid_utf8,
        has_bom,
        line_ending,
        content_hash,
    })
}

pub fn read_text_lossy(path: &Path) -> Result<String, String> {
    read_text_checked(path).map(|r| r.content)
}

pub fn scan_project(root_path: &Path) -> Result<ProjectIndex, String> {
    let (project_root, game_dir) = resolve_game_dir(root_path)?;
    let project_name = project_root
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Ren'Py Project".to_string());

    let mut scripts = Vec::new();
    let mut images = Vec::new();
    let mut audio = Vec::new();
    let mut asset_folders = Vec::new();
    let mut characters = Vec::new();

    let mut walker_entries: Vec<PathBuf> = Vec::new();
    for entry in WalkDir::new(&game_dir)
        .into_iter()
        .filter_entry(|e| !is_hidden_or_ignored(e, &game_dir))
        .filter_map(|e| e.ok())
    {
        if entry.path() == game_dir {
            continue;
        }
        if entry.file_type().is_dir() {
            let rel_dir = to_rel_slash(&game_dir, entry.path())
                .trim_end_matches('/')
                .to_string();
            let lower_dir = rel_dir.to_lowercase();
            if lower_dir == "images"
                || lower_dir.starts_with("images/")
                || lower_dir == "audio"
                || lower_dir.starts_with("audio/")
                || lower_dir == "gui"
                || lower_dir.starts_with("gui/")
            {
                asset_folders.push(rel_dir);
            }
        } else if entry.file_type().is_file() {
            walker_entries.push(entry.into_path());
        }
    }
    walker_entries.sort();
    asset_folders.sort();
    asset_folders.dedup();

    for full in walker_entries {
        let rel = to_rel_slash(&game_dir, &full);
        let lower = rel.to_lowercase();
        if lower.ends_with(".rpy") && !lower.ends_with(".rpyc") {
            let content = read_text_lossy(&full).unwrap_or_default();
            let blocks = parse_script(&content);
            let mut labels = Vec::new();
            for b in &blocks {
                match &b.kind {
                    BlockKind::Label { name } => {
                        labels.push(LabelRef {
                            name: name.clone(),
                            line: b.start_line,
                        });
                    }
                    BlockKind::DefineCharacter {
                        var_name,
                        display_name,
                        color,
                        image_tag,
                    } => {
                        characters.push(CharacterDef {
                            var_name: var_name.clone(),
                            display_name: display_name.clone(),
                            color: color.clone(),
                            image_tag: image_tag.clone(),
                            file: rel.clone(),
                            line: b.start_line,
                        });
                    }
                    BlockKind::DefineImage { tag, attrs, expr } => {
                        let expr_trim = expr.trim();
                        if expr_trim.len() >= 2 {
                            if let Some((inner, consumed)) = parse_quoted_string(expr_trim) {
                                if expr_trim[consumed..].trim().is_empty() {
                                    let img_full = game_dir.join(&inner);
                                    let full_spec = if attrs.is_empty() {
                                        tag.clone()
                                    } else {
                                        format!("{tag} {}", attrs.join(" "))
                                    };
                                    let rel_norm = inner.replace('\\', "/");
                                    images.push(ImageAsset {
                                        rel_path: rel_norm.clone(),
                                        abs_path: img_full.to_string_lossy().to_string(),
                                        spec: normalize_spec(&full_spec),
                                        tag: normalize_spec(tag),
                                        attrs: attrs.iter().map(|a| normalize_spec(a)).collect(),
                                        explicit_def: true,
                                        is_gui: rel_norm.to_lowercase().starts_with("gui/"),
                                    });
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            scripts.push(ScriptSummary {
                rel_path: rel,
                labels,
            });
        } else if lower.ends_with(".png")
            || lower.ends_with(".jpg")
            || lower.ends_with(".jpeg")
            || lower.ends_with(".webp")
            || lower.ends_with(".avif")
            || lower.ends_with(".svg")
        {
            let is_gui = lower.starts_with("gui/");
            let (spec, tag, attrs) = derive_image_spec(&rel);
            images.push(ImageAsset {
                rel_path: rel,
                abs_path: full.to_string_lossy().to_string(),
                spec,
                tag,
                attrs,
                explicit_def: false,
                is_gui,
            });
        } else if lower.ends_with(".ogg")
            || lower.ends_with(".mp3")
            || lower.ends_with(".wav")
            || lower.ends_with(".opus")
            || lower.ends_with(".flac")
        {
            let name = full
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| rel.clone());
            audio.push(AudioAsset {
                rel_path: rel,
                abs_path: full.to_string_lossy().to_string(),
                name,
            });
        }
    }

    scripts.sort_by_key(|s| (s.rel_path.starts_with("tl/"), s.rel_path.clone()));
    images.sort_by_key(|i| (i.is_gui, i.spec.clone()));

    Ok(ProjectIndex {
        root_path: project_root.to_string_lossy().to_string(),
        game_path: game_dir.to_string_lossy().to_string(),
        name: project_name,
        scripts,
        images,
        audio,
        asset_folders,
        characters,
    })
}

pub fn resolve_image_asset<'a>(index: &'a ProjectIndex, spec: &str) -> Option<&'a ImageAsset> {
    if let Some(path) = spec.strip_prefix("expression ") {
        let trimmed = path.trim();
        if let Some((rel_path, _consumed)) = parse_quoted_string(trimmed) {
            let norm_rel = rel_path.replace('\\', "/");
            return index.images.iter().find(|image| image.rel_path == norm_rel);
        }
    }
    let norm = normalize_spec(spec);
    if norm.is_empty() {
        return None;
    }
    // 1. Exact spec match (prefer explicit definition and non-GUI images)
    if let Some(found) = index
        .images
        .iter()
        .find(|img| img.explicit_def && img.spec == norm)
        .or_else(|| index.images.iter().find(|img| !img.is_gui && img.spec == norm))
        .or_else(|| index.images.iter().find(|img| img.spec == norm))
    {
        return Some(found);
    }
    // 2. Match by normalized tag + subset of tokens (prefer non-GUI)
    let tokens: Vec<&str> = norm.split_whitespace().collect();
    let tag = tokens[0];
    if let Some(found) = index
        .images
        .iter()
        .find(|img| !img.is_gui && img.tag == tag && tokens[1..].iter().all(|t| img.attrs.iter().any(|a| a == t)))
        .or_else(|| index.images.iter().find(|img| img.tag == tag && tokens[1..].iter().all(|t| img.attrs.iter().any(|a| a == t))))
    {
        return Some(found);
    }
    // 3. Fallback to first non-GUI image sharing the same tag
    index
        .images
        .iter()
        .find(|img| !img.is_gui && img.tag == tag)
        .or_else(|| index.images.iter().find(|img| img.tag == tag))
}

/// Validates and normalizes a relative path inside `game/` (rejecting traversal and invalid Windows chars).
pub fn sanitize_rel_path(raw: &str) -> Result<String, String> {
    let normalized = raw.trim().replace('\\', "/");
    let trimmed = normalized.trim_start_matches('/').trim_start_matches("./");
    if trimmed.is_empty() {
        return Err("파일 경로가 비어 있습니다.".to_string());
    }
    let mut parts: Vec<&str> = Vec::new();
    for seg in trimmed.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            return Err("상위 디렉터리(..) 이동 경로는 허용되지 않습니다.".to_string());
        }
        if seg.chars().any(|c| {
            c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')
        }) {
            return Err(format!("경로에 사용할 수 없는 문자가 포함되어 있습니다: {seg}"));
        }
        let cleaned = seg.trim_end_matches([' ', '.']);
        if cleaned.is_empty() {
            return Err(format!("올바르지 않은 경로 세그먼트입니다: {seg}"));
        }
        parts.push(cleaned);
    }
    if parts.is_empty() {
        return Err("올바른 파일 경로를 입력하세요.".to_string());
    }
    Ok(parts.join("/"))
}

/// Returns a collision-free destination path inside `dir`, appending `_1`, `_2`, ... before extension if needed.
pub fn unique_dest_path(dir: &Path, file_name: &str) -> PathBuf {
    let initial = dir.join(file_name);
    if !initial.exists() {
        return initial;
    }
    let p = Path::new(file_name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(file_name);
    let ext = p.extension().and_then(|s| s.to_str());
    let mut idx = 1usize;
    loop {
        let candidate_name = match ext {
            Some(e) if !e.is_empty() => format!("{stem}_{idx}.{e}"),
            _ => format!("{stem}_{idx}"),
        };
        let candidate = dir.join(candidate_name);
        if !candidate.exists() {
            return candidate;
        }
        idx += 1;
    }
}

/// Writes UTF-8 text atomically via a unique same-directory temp file + sync_all + rename.
/// Includes a monotonic sequence counter to avoid same-tick collisions and Windows rename retries
/// for transient Defender / indexer / OneDrive locks.
pub fn write_text_atomic(target: &Path, content: &str) -> Result<(), String> {
    use std::io::Write;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static ATOMIC_TMP_SEQ: AtomicU64 = AtomicU64::new(0);

    let parent = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent).map_err(|e| format!("디렉터리를 생성할 수 없습니다: {e}"))?;

    let file_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("script");
    let pid = std::process::id();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let seq = ATOMIC_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let temp = parent.join(format!(".{file_name}.{pid}.{nanos}.{seq}.tmp"));

    let mut out = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|e| format!("임시 파일 생성 실패: {e}"))?;
    let write_res = out.write_all(content.as_bytes()).and_then(|_| out.sync_all());
    drop(out);

    if let Err(e) = write_res {
        let _ = fs::remove_file(&temp);
        return Err(format!("임시 파일 쓰기 실패: {e}"));
    }

    #[cfg(windows)]
    {
        const BACKOFF_MS: [u64; 4] = [15, 30, 60, 100];
        let mut last_err = None;
        for attempt in 0..=BACKOFF_MS.len() {
            match fs::rename(&temp, target) {
                Ok(()) => return Ok(()),
                Err(e) => {
                    let retryable = e.kind() == std::io::ErrorKind::PermissionDenied
                        || matches!(e.raw_os_error(), Some(5) | Some(32));
                    if retryable && attempt < BACKOFF_MS.len() {
                        std::thread::sleep(std::time::Duration::from_millis(BACKOFF_MS[attempt]));
                        last_err = Some(e);
                        continue;
                    }
                    let _ = fs::remove_file(&temp);
                    return Err(format!("파일 저장 교체 실패: {e}"));
                }
            }
        }
        let _ = fs::remove_file(&temp);
        return Err(format!(
            "파일 저장 교체 실패: {}",
            last_err.map(|e| e.to_string()).unwrap_or_default()
        ));
    }

    #[cfg(not(windows))]
    {
        fs::rename(&temp, target).map_err(|e| {
            let _ = fs::remove_file(&temp);
            format!("파일 저장 교체 실패: {e}")
        })
    }
}
