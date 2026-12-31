use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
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
use crate::project_ops::{check_new_rel_path, is_windows_reserved_name};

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

/// What a source ZIP export contained, plus anything the user should know before sharing it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ZipExportReport {
    pub file_name: String,
    pub file_count: usize,
    pub size_bytes: u64,
    /// Included files that hold signing keys or secrets (project-relative).
    pub sensitive_files: Vec<String>,
    /// Links that were left out of the ZIP (project-relative).
    pub skipped_links: Vec<String>,
    /// Korean messages describing the two lists above.
    pub warnings: Vec<String>,
}

/// Folders left out of source ZIPs, matched by their place in the project so that ordinary asset
/// folders such as `game/images/tmp` are kept. `dirs` are lowercase and relative to the root.
fn is_excluded_dir(dirs: &[&str]) -> bool {
    if dirs.iter().any(|d| matches!(*d, ".git" | "__pycache__")) {
        return true;
    }
    matches!(
        dirs,
        ["cache" | "saves" | "tmp", ..]
            | ["game", "cache" | "saves", ..]
            | [".renpy-studio", "gui-backup" | "gui-before-restore" | "recovery", ..]
    )
}

fn is_sensitive_file(file_name: &str) -> bool {
    let lower = file_name.to_lowercase();
    lower.ends_with(".keystore")
        || lower.ends_with(".jks")
        || lower == ".env"
        || lower.starts_with(".env.")
        || lower == "local.properties"
}

fn rel_slash(path: &Path, base: &Path) -> String {
    path.strip_prefix(base)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

pub fn should_skip_zip_entry(entry: &walkdir::DirEntry, root: &Path, include_rpyc: bool) -> bool {
    if entry.path() == root {
        return false;
    }
    if entry.path().starts_with(root.join(".renpy-studio"))
        && entry.path().extension().is_some_and(|x| x == "tmp")
    {
        return true;
    }
    let name = entry.file_name().to_string_lossy();
    let lower = name.to_lowercase();
    if entry.file_type().is_dir() {
        let rel = rel_slash(entry.path(), root).to_lowercase();
        return is_excluded_dir(&rel.split('/').collect::<Vec<_>>());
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
    exclude: &[PathBuf],
    include_rpyc: bool,
    target: W,
) -> Result<ZipExportReport, String> {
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

    let mut report = ZipExportReport {
        file_name: format!("{prefix}-source.zip"),
        ..Default::default()
    };
    for entry in WalkDir::new(&root_canon)
        .into_iter()
        .filter_entry(|e| !should_skip_zip_entry(e, &root_canon, include_rpyc))
    {
        let entry = entry.map_err(|e| format!("프로젝트 파일 목록을 읽지 못했습니다: {e}"))?;
        if entry.file_type().is_symlink() {
            report.skipped_links.push(rel_slash(entry.path(), &root_canon));
            continue;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        if !exclude.is_empty() {
            let path_canon = strip_windows_verbatim_prefix(
                &path.canonicalize().unwrap_or_else(|_| path.to_path_buf()),
            );
            if exclude.contains(&path_canon) {
                continue;
            }
        }
        let rel = rel_slash(path, &root_canon);
        let zip_name = format!("{prefix}/{rel}");
        writer
            .start_file(&zip_name, options)
            .map_err(|e| format!("ZIP 항목 생성 실패 ({zip_name}): {e}"))?;
        let mut src = File::open(path).map_err(|e| format!("파일 열기 실패 ({rel}): {e}"))?;
        io::copy(&mut src, &mut writer).map_err(|e| format!("ZIP 쓰기 실패 ({rel}): {e}"))?;
        report.file_count += 1;
        if is_sensitive_file(&entry.file_name().to_string_lossy()) {
            report.sensitive_files.push(rel);
        }
    }

    writer
        .finish()
        .map_err(|e| format!("ZIP 마무리 실패: {e}"))?;
    if !report.sensitive_files.is_empty() {
        report.warnings.push(format!(
            "서명 키 또는 비밀 정보 파일이 ZIP에 포함되었습니다. 다른 사람에게 공유하기 전에 확인하세요: {}",
            report.sensitive_files.join(", ")
        ));
    }
    if !report.skipped_links.is_empty() {
        report.warnings.push(format!(
            "링크로 연결된 항목은 ZIP에 포함되지 않았습니다: {}",
            report.skipped_links.join(", ")
        ));
    }
    Ok(report)
}

fn canonical_dest(path: &Path) -> PathBuf {
    strip_windows_verbatim_prefix(&path.canonicalize().unwrap_or_else(|_| {
        let parent_canon = path
            .parent()
            .map(|p| if p.as_os_str().is_empty() { Path::new(".") } else { p })
            .and_then(|p| p.canonicalize().ok());
        match (parent_canon, path.file_name()) {
            (Some(p), Some(n)) => p.join(n),
            _ => path.to_path_buf(),
        }
    }))
}

/// Writes the ZIP to a temporary file next to `dest_zip_path` and renames it into place, so an
/// existing ZIP is only replaced by a complete one.
pub fn export_project_zip_to_file_with_report(
    project_root: &Path,
    dest_zip_path: &Path,
    include_rpyc: bool,
) -> Result<ZipExportReport, String> {
    static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

    resolve_game_dir(project_root)?;
    let dest_name = dest_zip_path
        .file_name()
        .ok_or_else(|| "ZIP 파일 이름을 확인할 수 없습니다.".to_string())?
        .to_string_lossy();
    if dest_zip_path.is_dir() {
        return Err(format!("같은 이름의 폴더가 있어 ZIP을 저장할 수 없습니다: {dest_name}"));
    }
    if let Some(parent) = dest_zip_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("저장 폴더를 생성할 수 없습니다: {e}"))?;
        }
    }

    let temp_path = dest_zip_path.with_file_name(format!(
        ".{dest_name}.{}.{}.tmp",
        std::process::id(),
        TMP_SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    let mut temp_file =
        File::create(&temp_path).map_err(|e| format!("ZIP 파일을 만들 수 없습니다: {e}"))?;
    let exclude = [canonical_dest(dest_zip_path), canonical_dest(&temp_path)];
    let written = write_project_zip(project_root, &exclude, include_rpyc, &mut temp_file)
        .and_then(|report| {
            temp_file
                .sync_all()
                .map_err(|e| format!("ZIP 마무리 실패: {e}"))?;
            Ok(report)
        });
    drop(temp_file);
    let result = written.and_then(|mut report| {
        report.size_bytes = fs::metadata(&temp_path).map(|m| m.len()).unwrap_or(0);
        report.file_name = dest_name.to_string();
        fs::rename(&temp_path, dest_zip_path)
            .map_err(|e| format!("ZIP 파일을 저장 위치로 옮기지 못했습니다: {e}"))?;
        Ok(report)
    });
    if result.is_err() {
        let _ = fs::remove_file(&temp_path);
    }
    result
}

pub fn export_project_zip_to_file(
    project_root: &Path,
    dest_zip_path: &Path,
    include_rpyc: bool,
) -> Result<(usize, u64), String> {
    export_project_zip_to_file_with_report(project_root, dest_zip_path, include_rpyc)
        .map(|report| (report.file_count, report.size_bytes))
}

pub fn export_project_zip_to_bytes_with_report(
    project_root: &Path,
    include_rpyc: bool,
) -> Result<(ZipExportReport, Vec<u8>), String> {
    let mut cursor = Cursor::new(Vec::<u8>::new());
    let mut report = write_project_zip(project_root, &[], include_rpyc, &mut cursor)?;
    let bytes = cursor.into_inner();
    report.size_bytes = bytes.len() as u64;
    Ok((report, bytes))
}

pub fn export_project_zip_to_bytes(
    project_root: &Path,
    include_rpyc: bool,
) -> Result<(String, usize, Vec<u8>), String> {
    export_project_zip_to_bytes_with_report(project_root, include_rpyc)
        .map(|(report, bytes)| (report.file_name, report.file_count, bytes))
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
    } else if is_windows_reserved_name(&trimmed) {
        format!("project_{trimmed}")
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

/// OS and VCS leftovers that never belong to a project, wherever they are in the ZIP.
fn is_zip_junk(parts: &[String]) -> bool {
    let Some((name, dirs)) = parts.split_last() else {
        return true;
    };
    dirs.iter()
        .any(|d| matches!(d.to_lowercase().as_str(), "__macosx" | ".git" | "__pycache__"))
        || matches!(
            name.to_lowercase().as_str(),
            ".ds_store" | "thumbs.db" | "desktop.ini"
        )
}

/// Names without the UTF-8 flag are decoded as CP437. CP949 (and unflagged UTF-8) Hangul always
/// uses bytes that CP437 shows as box-drawing or block characters, which real names never contain.
fn has_garbled_name(name: &str, raw: &[u8]) -> bool {
    name.as_bytes() != raw && name.chars().any(|c| ('\u{2500}'..='\u{259f}').contains(&c))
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
    let mut wrapper_dirs: HashSet<String> = HashSet::new();
    let mut script_wrapper_dirs: HashSet<String> = HashSet::new();
    let mut has_root_game_dir = false;
    let mut has_rpy_file = false;
    let mut has_script_file = false;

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
        if entry.is_dir() || is_zip_junk(&parts) {
            continue;
        }
        if has_garbled_name(&raw_name, entry.name_raw()) {
            return Err(
                "ZIP 안의 한글 등 파일 이름이 UTF-8로 저장되지 않아 올바르게 읽을 수 없습니다. UTF-8 파일 이름을 지원하는 압축 프로그램으로 다시 압축한 뒤 가져와 주세요."
                    .to_string(),
            );
        }

        if parts.len() >= 2 && parts[0].eq_ignore_ascii_case("game") {
            has_root_game_dir = true;
        }
        let file_name = parts.last().map(|n| n.to_lowercase()).unwrap_or_default();
        let is_script = [".rpy", ".rpyc", ".rpa"].iter().any(|ext| file_name.ends_with(ext));
        if parts.len() >= 3 && parts[1].eq_ignore_ascii_case("game") {
            wrapper_dirs.insert(parts[0].clone());
            if is_script {
                script_wrapper_dirs.insert(parts[0].clone());
            }
        }
        has_rpy_file |= file_name.ends_with(".rpy");
        has_script_file |= is_script;

        valid_entries.push((i, parts, entry.size()));
    }

    if valid_entries.is_empty() {
        return Err("ZIP 파일에 가져올 수 있는 프로젝트 파일이 없습니다.".to_string());
    }
    if !has_root_game_dir && wrapper_dirs.is_empty() && !has_rpy_file {
        return Err(
            "Ren'Py 프로젝트 구조(game/ 폴더 또는 .rpy 스크립트)를 ZIP 파일에서 찾지 못했습니다."
                .to_string(),
        );
    }

    // An asset folder such as `images/game/` is not a project. When the ZIP has scripts, only an
    // `X/game/` that holds some can be the wrapper; otherwise the ZIP is the contents of `game/`.
    if has_script_file {
        wrapper_dirs = script_wrapper_dirs;
    }
    if !has_root_game_dir && wrapper_dirs.len() > 1 {
        let mut names: Vec<String> = wrapper_dirs.into_iter().collect();
        names.sort();
        return Err(format!(
            "ZIP 파일에 game/ 폴더를 가진 프로젝트가 여러 개 있습니다. 하나만 담아 다시 압축해 주세요: {}",
            names.join(", ")
        ));
    }
    let single_wrapper = wrapper_dirs.into_iter().next().filter(|_| !has_root_game_dir);
    let wrap_into_game = !has_root_game_dir && single_wrapper.is_none();

    // Map each entry to its place in the project, then drop caches, saves and editor backups.
    let mut total_bytes: u64 = 0;
    let mut planned: Vec<(usize, Vec<String>, bool)> = Vec::with_capacity(valid_entries.len());
    for (idx, mut parts, size) in valid_entries {
        let mut outside_wrapper = false;
        if let Some(wrapper) = &single_wrapper {
            if parts.len() > 1 && parts[0] == *wrapper {
                parts.remove(0);
            } else {
                outside_wrapper = true;
            }
        } else if wrap_into_game {
            parts.insert(0, "game".to_string());
        }
        let dirs: Vec<String> = parts[..parts.len() - 1]
            .iter()
            .map(|d| d.to_lowercase())
            .collect();
        if is_excluded_dir(&dirs.iter().map(String::as_str).collect::<Vec<_>>()) {
            continue;
        }
        total_bytes = total_bytes.saturating_add(size);
        if total_bytes > MAX_ZIP_UNCOMPRESSED_BYTES {
            return Err("ZIP 압축 해제 용량이 허용 한도(512 MB)를 초과했습니다.".to_string());
        }
        planned.push((idx, parts, outside_wrapper));
    }
    // Files next to the wrapper folder go last so they can never replace project files.
    planned.sort_by_key(|(_, _, outside_wrapper)| *outside_wrapper);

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

    // Pass 2: extract validated files strictly inside dest_root.
    let mut extracted_bytes: u64 = 0;
    for (idx, parts, outside_wrapper) in planned {
        let clean_rel = sanitize_rel_path(&parts.join("/"))?;
        let mut out_path = dest_root.join(&clean_rel);
        if outside_wrapper && out_path.exists() {
            if let (Some(parent), Some(name)) = (out_path.parent(), parts.last()) {
                out_path = unique_dest_path(parent, name);
            }
        }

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
    if is_windows_reserved_name(&cleaned) {
        return Err(format!("Windows 예약 이름은 파일 이름으로 사용할 수 없습니다: {cleaned}"));
    }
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

    // Validate every file first so a rejected one never leaves the others half imported.
    let mut decoded = Vec::with_capacity(files.len());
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
        let bytes = decode_base64(&item.base64_data)
            .map_err(|e| format!("파일 데이터를 읽을 수 없습니다 ({file_name}): {e}"))?;
        decoded.push((file_name, bytes));
    }

    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("대상 폴더를 생성할 수 없습니다: {e}"))?;
    let mut added = Vec::new();
    for (file_name, bytes) in decoded {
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
    if !full.exists() {
        check_new_rel_path(&clean)?;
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
    // Compare real paths: on a case-insensitive disk `images/BG` is the existing `images/bg`.
    let same_dir = match (src.parent().map(Path::canonicalize), dest_dir.canonicalize()) {
        (Some(Ok(from)), Ok(to)) => from == to,
        _ => src.parent() == Some(dest_dir.as_path()),
    };
    if same_dir {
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
    // Report the folder's spelling on disk, which can differ in case from the requested one.
    let new_rel = match (dest.canonicalize(), game_dir.canonicalize()) {
        (Ok(real), Ok(base)) if real.starts_with(&base) => rel_slash(&real, &base),
        _ => rel_slash(&dest, &game_dir),
    };
    let index = scan_project(&root)?;
    Ok((new_rel, index))
}

