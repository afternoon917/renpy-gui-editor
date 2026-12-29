use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::gui_ops::decode_base64;
use crate::model::ProjectIndex;
use crate::project::{
    resolve_game_dir, sanitize_rel_path, scan_project, strip_windows_verbatim_prefix,
    unique_dest_path,
};

const MAX_ZIP_ENTRIES: usize = 5_000;
const MAX_ZIP_UNCOMPRESSED_BYTES: u64 = 512 * 1024 * 1024; // 512 MiB

const ALLOWED_ASSET_EXTS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "avif", "svg", "ogg", "opus", "mp3", "wav", "flac",
];
const ALLOWED_FONT_EXTS: &[&str] = &["ttf", "otf", "ttc"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManagedProjectInfo {
    pub name: String,
    pub folder_name: String,
    pub root_path: String,
    pub script_count: usize,
    pub image_count: usize,
    pub audio_count: usize,
    pub updated_epoch: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedAssetByte {
    pub file_name: String,
    pub base64_data: String,
}

pub fn should_skip_zip_entry(entry: &walkdir::DirEntry, root: &Path, include_rpyc: bool) -> bool {
    if entry.path() == root {
        return false;
    }
    if entry.path().starts_with(root.join(".renpy-studio")) &&
       (entry.path().ends_with(".renpy-studio/recovery") || entry.path().extension().is_some_and(|x|x=="tmp")) {
        return true;
    }
    let name = entry.file_name().to_string_lossy();
    let lower = name.to_lowercase();
    if entry.file_type().is_dir() {
        return matches!(
            lower.as_str(),
            ".git" | "cache" | "saves" | "tmp" | "__pycache__" | "gui-backup"
        );
    }
    if lower.ends_with(".bak") || lower.ends_with('~') {
        return true;
    }
    if !include_rpyc && (lower.ends_with(".rpyc") || lower.ends_with(".rpyb")) {
        return true;
    }
    false
}

fn write_project_zip<W: Write + io::Seek>(
    project_root: &Path,
    dest_canon: Option<&Path>,
    include_rpyc: bool,
    target: W,
) -> Result<(String, usize), String> {
    let (root, _) = resolve_game_dir(project_root)?;
    let root_canon =
        strip_windows_verbatim_prefix(&root.canonicalize().unwrap_or_else(|_| root.clone()));
    let prefix = root_canon
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("renpy_project")
        .to_string();

    let mut writer = ZipWriter::new(target);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut file_count = 0usize;
    for entry in WalkDir::new(&root_canon)
        .into_iter()
        .filter_entry(|e| !should_skip_zip_entry(e, &root_canon, include_rpyc))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        if let Some(d_canon) = dest_canon {
            let path_canon = strip_windows_verbatim_prefix(
                &path.canonicalize().unwrap_or_else(|_| path.to_path_buf()),
            );
            if path_canon == d_canon {
                continue;
            }
        }
        let rel = path
            .strip_prefix(&root_canon)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        let zip_name = format!("{prefix}/{rel}");
        writer
            .start_file(&zip_name, options)
            .map_err(|e| format!("ZIP 항목 생성 실패 ({zip_name}): {e}"))?;
        let mut src = File::open(path).map_err(|e| format!("파일 열기 실패 ({rel}): {e}"))?;
        io::copy(&mut src, &mut writer).map_err(|e| format!("ZIP 쓰기 실패 ({rel}): {e}"))?;
        file_count += 1;
    }

    writer
        .finish()
        .map_err(|e| format!("ZIP 마무리 실패: {e}"))?;
    Ok((prefix, file_count))
}

pub fn export_project_zip_to_file(
    project_root: &Path,
    dest_zip_path: &Path,
    include_rpyc: bool,
) -> Result<(usize, u64), String> {
    if let Some(parent) = dest_zip_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("저장 폴더를 생성할 수 없습니다: {e}"))?;
        }
    }
    let zip_file =
        File::create(dest_zip_path).map_err(|e| format!("ZIP 파일을 만들 수 없습니다: {e}"))?;
    let dest_canon = strip_windows_verbatim_prefix(
        &dest_zip_path.canonicalize().unwrap_or_else(|_| {
            let parent_canon = dest_zip_path
                .parent()
                .map(|p| if p.as_os_str().is_empty() { Path::new(".") } else { p })
                .and_then(|p| p.canonicalize().ok())
                .map(|p| strip_windows_verbatim_prefix(&p));
            match (parent_canon, dest_zip_path.file_name()) {
                (Some(p), Some(n)) => p.join(n),
                _ => dest_zip_path.to_path_buf(),
            }
        }),
    );
    let (_, file_count) = write_project_zip(project_root, Some(&dest_canon), include_rpyc, zip_file)?;
    let size_bytes = fs::metadata(dest_zip_path).map(|m| m.len()).unwrap_or(0);
    Ok((file_count, size_bytes))
}

pub fn export_project_zip_to_bytes(
    project_root: &Path,
    include_rpyc: bool,
) -> Result<(String, usize, Vec<u8>), String> {
    let mut cursor = Cursor::new(Vec::<u8>::new());
    let (prefix, file_count) = write_project_zip(project_root, None, include_rpyc, &mut cursor)?;
    let file_name = format!("{prefix}-source.zip");
    Ok((file_name, file_count, cursor.into_inner()))
}

fn dir_latest_mtime_epoch(dir: &Path) -> u64 {
    let mut latest = fs::metadata(dir)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let game_dir = dir.join("game");
    if game_dir.is_dir() {
        for entry in WalkDir::new(&game_dir).max_depth(3).into_iter().filter_map(|e| e.ok()) {
            if let Ok(meta) = entry.metadata() {
                if let Ok(m) = meta.modified() {
                    if let Ok(dur) = m.duration_since(UNIX_EPOCH) {
                        if dur.as_secs() > latest {
                            latest = dur.as_secs();
                        }
                    }
                }
            }
        }
    }
    latest
}

pub fn list_managed_projects(projects_dir: &Path) -> Result<Vec<ManagedProjectInfo>, String> {
    if !projects_dir.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let entries = fs::read_dir(projects_dir)
        .map_err(|e| format!("프로젝트 보관함을 읽을 수 없습니다: {e}"))?;

    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let folder_name = entry.file_name().to_string_lossy().to_string();
        if folder_name.starts_with('.') {
            continue;
        }
        if !path.join("game").is_dir() {
            continue;
        }
        let Ok(index) = scan_project(&path) else {
            continue;
        };
        let image_count = index.images.iter().filter(|i| !i.is_gui).count();
        let updated_epoch = dir_latest_mtime_epoch(&path);
        out.push(ManagedProjectInfo {
            name: index.name,
            folder_name,
            root_path: index.root_path,
            script_count: index.scripts.len(),
            image_count,
            audio_count: index.audio.len(),
            updated_epoch,
        });
    }

    out.sort_by(|a, b| {
        b.updated_epoch
            .cmp(&a.updated_epoch)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

fn sanitize_folder_stem(raw: &str) -> String {
    let base = raw.trim().trim_end_matches([' ', '.']);
    let stripped = base
        .strip_suffix(".zip")
        .or_else(|| base.strip_suffix(".ZIP"))
        .unwrap_or(base);
    let cleaned: String = stripped
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        "imported_project".to_string()
    } else {
        trimmed
    }
}

fn unique_project_dir(projects_dir: &Path, desired_name: &str) -> PathBuf {
    let base = sanitize_folder_stem(desired_name);
    let first = projects_dir.join(&base);
    if !first.exists() {
        return first;
    }
    let mut i = 1usize;
    loop {
        let candidate = projects_dir.join(format!("{base}_{i}"));
        if !candidate.exists() {
            return candidate;
        }
        i += 1;
    }
}

fn validate_safe_zip_components(raw_name: &str) -> Result<Vec<String>, String> {
    let normalized = raw_name.replace('\\', "/");
    if normalized.starts_with('/') {
        return Err(format!("ZIP 내부 절대 경로는 허용되지 않습니다: {raw_name}"));
    }
    // Reject Windows drive prefix like C:/...
    let bytes = normalized.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!("ZIP 내부 드라이브 경로는 허용되지 않습니다: {raw_name}"));
    }

    let mut parts = Vec::new();
    for seg in normalized.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            return Err(format!("안전하지 않은 ZIP 경로(상위 폴더 참조)입니다: {raw_name}"));
        }
        parts.push(seg.to_string());
    }
    Ok(parts)
}

fn should_skip_imported_parts(parts: &[String]) -> bool {
    if parts.is_empty() {
        return true;
    }
    for (idx, seg) in parts.iter().enumerate() {
        let lower = seg.to_lowercase();
        let is_last = idx + 1 == parts.len();
        if !is_last
            && matches!(
                lower.as_str(),
                "__macosx" | ".git" | "cache" | "saves" | "tmp" | "__pycache__" | "gui-backup"
            )
        {
            return true;
        }
        if is_last && matches!(lower.as_str(), ".ds_store" | "thumbs.db" | "desktop.ini") {
            return true;
        }
    }
    false
}

struct DirCleanupGuard<'a> {
    dir: &'a Path,
    active: bool,
}

impl Drop for DirCleanupGuard<'_> {
    fn drop(&mut self) {
        if self.active {
            let _ = fs::remove_dir_all(self.dir);
        }
    }
}

pub fn import_project_zip_bytes(
    projects_dir: &Path,
    archive_name: &str,
    zip_bytes: &[u8],
) -> Result<ProjectIndex, String> {
    fs::create_dir_all(projects_dir)
        .map_err(|e| format!("프로젝트 보관함을 생성할 수 없습니다: {e}"))?;

    let reader = Cursor::new(zip_bytes);
    let mut archive =
        ZipArchive::new(reader).map_err(|e| format!("ZIP 파일을 열 수 없습니다: {e}"))?;

    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(format!(
            "ZIP 파일 항목 수({}개)가 허용 한도({MAX_ZIP_ENTRIES}개)를 초과했습니다.",
            archive.len()
        ));
    }

    // Pass 1: validate every entry path for Zip-Slip and inspect layout.
    let mut valid_entries: Vec<(usize, Vec<String>, u64)> = Vec::new();
    let mut total_bytes: u64 = 0;
    let mut top_dirs: HashSet<String> = HashSet::new();
    let mut has_root_game_dir = false;
    let mut has_nested_game_dir = false;
    let mut has_rpy_file = false;

    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| format!("ZIP 항목 읽기 실패: {e}"))?;
        let raw_name = entry.name().to_string();
        // Enforce zip crate enclosed_name safety in addition to explicit component checks.
        if entry.enclosed_name().is_none() {
            return Err(format!("안전하지 않은 ZIP 경로가 감지되었습니다: {raw_name}"));
        }
        let parts = validate_safe_zip_components(&raw_name)?;
        if entry.is_dir() || should_skip_imported_parts(&parts) {
            continue;
        }

        let size = entry.size();
        total_bytes = total_bytes.saturating_add(size);
        if total_bytes > MAX_ZIP_UNCOMPRESSED_BYTES {
            return Err("ZIP 압축 해제 용량이 허용 한도(512 MB)를 초과했습니다.".to_string());
        }

        if parts.len() >= 2 && parts[0].eq_ignore_ascii_case("game") {
            has_root_game_dir = true;
        }
        if parts.len() >= 3 && parts[1].eq_ignore_ascii_case("game") {
            has_nested_game_dir = true;
        }
        if !parts.is_empty() {
            top_dirs.insert(parts[0].clone());
        }
        if parts
            .last()
            .map(|n| n.to_lowercase().ends_with(".rpy"))
            .unwrap_or(false)
        {
            has_rpy_file = true;
        }

        valid_entries.push((i, parts, size));
    }

    if valid_entries.is_empty() {
        return Err("ZIP 파일에 가져올 수 있는 프로젝트 파일이 없습니다.".to_string());
    }
    if !has_root_game_dir && !has_nested_game_dir && !has_rpy_file {
        return Err(
            "Ren'Py 프로젝트 구조(game/ 폴더 또는 .rpy 스크립트)를 ZIP 파일에서 찾지 못했습니다."
                .to_string(),
        );
    }

    let single_wrapper = if !has_root_game_dir && has_nested_game_dir && top_dirs.len() == 1 {
        top_dirs.iter().next().cloned()
    } else {
        None
    };

    let desired_name = single_wrapper
        .clone()
        .unwrap_or_else(|| sanitize_folder_stem(archive_name));
    let dest_root = unique_project_dir(projects_dir, &desired_name);
    fs::create_dir_all(&dest_root)
        .map_err(|e| format!("대상 프로젝트 폴더를 생성할 수 없습니다: {e}"))?;
    let mut cleanup_guard = DirCleanupGuard {
        dir: &dest_root,
        active: true,
    };

    let wrap_into_game = !has_root_game_dir && single_wrapper.is_none();

    // Pass 2: extract validated files strictly inside dest_root.
    let mut extracted_bytes: u64 = 0;
    for (idx, parts, _) in valid_entries {
        let rel_parts: Vec<String> = if single_wrapper.is_some() {
            parts[1..].to_vec()
        } else if wrap_into_game {
            let mut v = Vec::with_capacity(parts.len() + 1);
            v.push("game".to_string());
            v.extend(parts);
            v
        } else {
            parts
        };

        if rel_parts.is_empty() {
            continue;
        }
        let rel_joined = rel_parts.join("/");
        let clean_rel = sanitize_rel_path(&rel_joined)?;
        let out_path = dest_root.join(&clean_rel);

        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("폴더 생성 실패 ({clean_rel}): {e}"))?;
        }

        let mut entry = archive
            .by_index(idx)
            .map_err(|e| format!("ZIP 항목 열기 실패 ({clean_rel}): {e}"))?;
        let remaining = MAX_ZIP_UNCOMPRESSED_BYTES.saturating_sub(extracted_bytes);
        let mut buf = Vec::new();
        let mut limited = entry.by_ref().take(remaining.saturating_add(1));
        limited
            .read_to_end(&mut buf)
            .map_err(|e| format!("ZIP 파일 읽기 실패 ({clean_rel}): {e}"))?;
        extracted_bytes = extracted_bytes.saturating_add(buf.len() as u64);
        if extracted_bytes > MAX_ZIP_UNCOMPRESSED_BYTES {
            return Err("ZIP 압축 해제 용량이 허용 한도(512 MB)를 초과했습니다.".to_string());
        }
        fs::write(&out_path, &buf).map_err(|e| format!("파일 쓰기 실패 ({clean_rel}): {e}"))?;
    }

    if !dest_root.join("game").is_dir() {
        return Err("압축 해제 후 game/ 폴더를 찾을 수 없습니다.".to_string());
    }

    let index = scan_project(&dest_root)?;
    cleanup_guard.active = false;
    Ok(index)
}

pub fn delete_managed_project(projects_dir: &Path, project_root: &Path) -> Result<(), String> {
    if !projects_dir.exists() {
        return Err("프로젝트 보관함이 존재하지 않습니다.".to_string());
    }
    if !project_root.exists() {
        return Err("삭제할 프로젝트 폴더를 찾을 수 없습니다.".to_string());
    }
    let dir_canon = strip_windows_verbatim_prefix(
        &projects_dir
            .canonicalize()
            .map_err(|e| format!("보관함 경로 확인 실패: {e}"))?,
    );
    let target_canon = strip_windows_verbatim_prefix(
        &project_root
            .canonicalize()
            .map_err(|e| format!("프로젝트 경로 확인 실패: {e}"))?,
    );
    if target_canon == dir_canon || !target_canon.starts_with(&dir_canon) {
        return Err("내장 보관함 외부의 폴더는 삭제할 수 없습니다.".to_string());
    }
    // Reject nested deletion beyond direct child project directory for extra safety.
    let rel = target_canon
        .strip_prefix(&dir_canon)
        .map_err(|_| "프로젝트 경로 검증 실패".to_string())?;
    let comps: Vec<_> = rel
        .components()
        .filter(|c| matches!(c, Component::Normal(_)))
        .collect();
    if comps.len() != 1 {
        return Err("보관함의 최상위 프로젝트 폴더만 삭제할 수 있습니다.".to_string());
    }

    fs::remove_dir_all(&target_canon)
        .map_err(|e| format!("프로젝트 삭제 실패: {e}"))
}

fn clean_file_name_only(raw: &str) -> Result<String, String> {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw).trim();
    if base.is_empty() || base == "." || base == ".." {
        return Err(format!("유효하지 않은 파일 이름입니다: {raw}"));
    }
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    Ok(cleaned)
}

pub fn import_asset_bytes_to_project(
    project_root: &Path,
    target_subdir: &str,
    files: &[ImportedAssetByte],
) -> Result<(Vec<String>, ProjectIndex), String> {
    let (root, game_dir) = resolve_game_dir(project_root)?;
    let clean_sub = if target_subdir.trim().is_empty() {
        String::new()
    } else {
        sanitize_rel_path(target_subdir)?
    };
    let dest_dir = if clean_sub.is_empty() {
        game_dir.clone()
    } else {
        game_dir.join(&clean_sub)
    };
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("대상 폴더를 생성할 수 없습니다: {e}"))?;

    let mut added = Vec::new();
    for item in files {
        let file_name = clean_file_name_only(&item.file_name)?;
        let ext = Path::new(&file_name)
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();
        if !ALLOWED_ASSET_EXTS.contains(&ext.as_str()) {
            return Err(format!("지원하지 않는 에셋 형식입니다: {file_name}"));
        }
        let bytes = decode_base64(&item.base64_data)?;
        let dest = unique_dest_path(&dest_dir, &file_name);
        fs::write(&dest, &bytes).map_err(|e| format!("파일 저장 실패 ({file_name}): {e}"))?;
        let rel = dest
            .strip_prefix(&game_dir)
            .unwrap_or(&dest)
            .to_string_lossy()
            .replace('\\', "/");
        added.push(rel);
    }

    let index = scan_project(&root)?;
    Ok((added, index))
}

pub fn import_font_bytes_to_project(
    project_root: &Path,
    file_name: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let (_, game_dir) = resolve_game_dir(project_root)?;
    let clean_name = clean_file_name_only(file_name)?;
    let ext = Path::new(&clean_name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    if !ALLOWED_FONT_EXTS.contains(&ext.as_str()) {
        return Err(format!(
            "지원하지 않는 폰트 형식입니다 (.ttf, .otf, .ttc, .woff, .woff2): {clean_name}"
        ));
    }
    let fonts_dir = game_dir.join("fonts");
    fs::create_dir_all(&fonts_dir)
        .map_err(|e| format!("fonts 폴더를 생성할 수 없습니다: {e}"))?;
    let dest = unique_dest_path(&fonts_dir, &clean_name);
    fs::write(&dest, bytes).map_err(|e| format!("폰트 저장 실패 ({clean_name}): {e}"))?;
    let rel = dest
        .strip_prefix(&game_dir)
        .unwrap_or(&dest)
        .to_string_lossy()
        .replace('\\', "/");
    Ok(rel)
}

const IMAGE_ASSET_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp", "avif", "svg"];
const AUDIO_ASSET_EXTS: &[&str] = &["ogg", "opus", "mp3", "wav", "flac"];

fn is_allowed_asset_folder(kind_filter: Option<&str>, clean: &str) -> bool {
    let lower = clean.to_lowercase();
    let is_images = lower == "images" || lower.starts_with("images/");
    let is_gui = lower == "gui" || lower.starts_with("gui/");
    let is_audio = lower == "audio" || lower.starts_with("audio/");
    match kind_filter {
        Some("image") => is_images || is_gui,
        Some("audio") => clean.is_empty() || is_audio,
        _ => is_images || is_gui || is_audio,
    }
}

pub fn create_asset_folder_in_project(
    project_root: &Path,
    rel_folder: &str,
) -> Result<(String, ProjectIndex), String> {
    let (root, game_dir) = resolve_game_dir(project_root)?;
    let clean = sanitize_rel_path(rel_folder)?.trim_end_matches('/').to_string();
    if !is_allowed_asset_folder(None, &clean) {
        return Err(format!(
            "에셋 폴더는 images/, audio/, gui/ 아래에만 만들 수 있습니다: {clean}"
        ));
    }
    let full = game_dir.join(&clean);
    if full.is_file() {
        return Err(format!("같은 이름의 파일이 이미 존재합니다: {clean}"));
    }
    fs::create_dir_all(&full).map_err(|e| format!("폴더를 생성할 수 없습니다 ({clean}): {e}"))?;
    let index = scan_project(&root)?;
    Ok((clean, index))
}

pub fn move_asset_file_in_project(
    project_root: &Path,
    from_rel: &str,
    target_folder: &str,
) -> Result<(String, ProjectIndex), String> {
    let (root, game_dir) = resolve_game_dir(project_root)?;
    let clean_from = sanitize_rel_path(from_rel)?;
    let src = game_dir.join(&clean_from);
    if !src.is_file() {
        return Err(format!("이동할 에셋 파일을 찾을 수 없습니다: {clean_from}"));
    }
    let ext = src
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    let kind = if IMAGE_ASSET_EXTS.contains(&ext.as_str()) {
        "image"
    } else if AUDIO_ASSET_EXTS.contains(&ext.as_str()) {
        "audio"
    } else {
        return Err(format!("지원하지 않는 에셋 형식입니다: {clean_from}"));
    };

    let clean_target = if target_folder.trim().is_empty() {
        String::new()
    } else {
        sanitize_rel_path(target_folder)?
            .trim_end_matches('/')
            .to_string()
    };
    if !is_allowed_asset_folder(Some(kind), &clean_target) {
        return Err(if kind == "image" {
            format!("이미지는 images/ 또는 gui/ 폴더로만 이동할 수 있습니다: {clean_target}")
        } else {
            format!("오디오는 game/ 루트 또는 audio/ 폴더로만 이동할 수 있습니다: {clean_target}")
        });
    }

    let dest_dir = if clean_target.is_empty() {
        game_dir.clone()
    } else {
        game_dir.join(&clean_target)
    };
    if src.parent() == Some(dest_dir.as_path()) {
        return Ok((clean_from, scan_project(&root)?));
    }
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| format!("파일 이름을 읽을 수 없습니다: {clean_from}"))?;
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("대상 폴더를 생성할 수 없습니다: {e}"))?;
    let dest = unique_dest_path(&dest_dir, file_name);
    if fs::rename(&src, &dest).is_err() {
        fs::copy(&src, &dest).map_err(|e| format!("파일 이동(복사) 실패 ({file_name}): {e}"))?;
        fs::remove_file(&src).map_err(|e| format!("원본 파일 삭제 실패 ({file_name}): {e}"))?;
    }
    let new_rel = dest
        .strip_prefix(&game_dir)
        .unwrap_or(&dest)
        .to_string_lossy()
        .replace('\\', "/");
    let index = scan_project(&root)?;
    Ok((new_rel, index))
}

