mod export_paths;
mod runner;
mod settings_store;
#[cfg(test)]
mod test_util;

use std::fs;
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "android"))]
use std::process::Command;
use std::sync::{Mutex, MutexGuard};

use renpy_editor_core::{
    apply_edit_patch, apply_project_gui_design as core_apply_gui_design, build_flow_graph,
    check_new_rel_path, content_hash_bytes, create_asset_folder_in_project, decode_base64,
    delete_managed_project as core_delete_managed_project, detect_line_ending, encode_base64,
    evaluate_scene_state, export_project_zip_to_bytes_with_report,
    export_project_zip_to_file_with_report, format_text_for_disk, import_asset_bytes_to_project, import_font_bytes_to_project,
    import_project_font as core_import_project_font, import_project_zip_bytes,
    list_managed_projects as core_list_managed_projects, move_asset_file_in_project, parse_script,
    read_project_build_config as core_read_build_config,
    read_project_gui_design as core_read_gui_design, read_text_checked, resolve_game_dir,
    restore_project_gui_backup as core_restore_gui_backup, sanitize_rel_path,
    scaffold_new_project, scan_project, strip_windows_verbatim_prefix, unique_dest_path,
    update_project_build_config as core_update_build_config, write_text_atomic,
    ApplyGuiDesignRequest, ApplyGuiDesignResult, BlockEditPatch, FlowGraph, GuiDesignLoadResult,
    ImportedAssetByte, ManagedProjectInfo, NewProjectOptions, ProjectBuildConfig, ProjectIndex,
    SceneState, ScriptBlock,
};
use runner::{
    clean_path_str, list_dir_artifacts, EditorSettings, ExportArtifactEntry, ExportGameRequest,
    RenpyRunner, SdkExportCapabilities, ZipExportResult,
};
#[cfg(not(target_os = "android"))]
use runner::{inspect_sdk_capabilities, run_sdk_generate_gui, LogEvent};
use serde::Serialize;
use settings_store::{load_settings, store_settings};
use tauri::{AppHandle, Manager, RunEvent, State};
#[cfg(not(target_os = "android"))]
use tauri::Emitter;

/// Heavy commands run off the main thread, so ones that pick or fill a project folder take this lock.
static PROJECT_DIR_LOCK: Mutex<()> = Mutex::new(());

fn lock_project_dirs() -> MutexGuard<'static, ()> {
    PROJECT_DIR_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

struct AppState {
    settings: Mutex<EditorSettings>,
    #[cfg_attr(target_os = "android", allow(dead_code))]
    runner: RenpyRunner,
}

#[derive(Debug, Clone, Serialize)]
struct ScriptFilePayload {
    rel_path: String,
    content: String,
    blocks: Vec<ScriptBlock>,
    #[serde(default)]
    encoding_warning: Option<String>,
    #[serde(default)]
    has_bom: bool,
    #[serde(default)]
    line_ending: String,
    #[serde(default)]
    content_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct RuntimeCapabilities {
    platform: String,
    is_mobile: bool,
    can_run_renpy: bool,
    can_pick_directory: bool,
    can_open_explorer: bool,
    projects_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct ZipBase64ExportResult {
    file_name: String,
    file_count: usize,
    size_bytes: u64,
    base64_zip: String,
    warnings: Vec<String>,
    sensitive_files: Vec<String>,
    skipped_links: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
struct AssetFolderResult {
    folder: String,
    index: ProjectIndex,
}

#[derive(Debug, Clone, Serialize)]
struct MovedAssetResult {
    from: String,
    to: String,
    index: ProjectIndex,
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("settings.json"))
        .map_err(|e| format!("앱 데이터 경로를 확인할 수 없습니다: {e}"))
}

fn load_settings_from_disk(app: &AppHandle) -> EditorSettings {
    settings_path(app)
        .map(|p| load_settings(&p))
        .unwrap_or_default()
}

fn allow_project_assets(app: &AppHandle, root: &str) {
    let _ = app
        .asset_protocol_scope()
        .allow_directory(Path::new(root), true);
}

fn managed_projects_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("앱 데이터 경로를 확인할 수 없습니다: {e}"))?;
    let dir = base.join("projects");
    fs::create_dir_all(&dir)
        .map_err(|e| format!("프로젝트 보관함 폴더를 생성할 수 없습니다: {e}"))?;
    let cleaned = strip_windows_verbatim_prefix(&dir.canonicalize().unwrap_or(dir));
    allow_project_assets(app, &cleaned.to_string_lossy());
    Ok(cleaned)
}

#[tauri::command]
fn get_runtime_capabilities(app: AppHandle) -> RuntimeCapabilities {
    let is_mobile = cfg!(target_os = "android") || cfg!(target_os = "ios");
    let platform = if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
    .to_string();
    let projects_dir = managed_projects_dir(&app)
        .ok()
        .map(|p| p.to_string_lossy().to_string());

    RuntimeCapabilities {
        platform,
        is_mobile,
        can_run_renpy: !is_mobile,
        can_pick_directory: !is_mobile,
        can_open_explorer: !is_mobile,
        projects_dir,
    }
}

#[tauri::command(async)]
fn list_managed_projects(app: AppHandle) -> Result<Vec<ManagedProjectInfo>, String> {
    let dir = managed_projects_dir(&app)?;
    core_list_managed_projects(&dir)
}

#[tauri::command(async)]
fn import_project_zip(
    app: AppHandle,
    archive_name: String,
    base64_zip: String,
) -> Result<ProjectIndex, String> {
    let dir = managed_projects_dir(&app)?;
    let bytes = decode_base64(&base64_zip)?;
    let _guard = lock_project_dirs();
    let index = import_project_zip_bytes(&dir, &archive_name, &bytes)?;
    allow_project_assets(&app, &index.root_path);
    Ok(index)
}

#[tauri::command(async)]
fn export_project_zip_base64(
    project_root: String,
    include_rpyc: bool,
) -> Result<ZipBase64ExportResult, String> {
    let (report, zip_bytes) =
        export_project_zip_to_bytes_with_report(Path::new(&project_root), include_rpyc)?;
    let base64_zip = encode_base64(&zip_bytes);
    Ok(ZipBase64ExportResult {
        file_name: report.file_name,
        file_count: report.file_count,
        size_bytes: report.size_bytes,
        base64_zip,
        warnings: report.warnings,
        sensitive_files: report.sensitive_files,
        skipped_links: report.skipped_links,
    })
}

#[tauri::command]
fn delete_managed_project(app: AppHandle, project_root: String) -> Result<(), String> {
    let dir = managed_projects_dir(&app)?;
    core_delete_managed_project(&dir, Path::new(&project_root))
}

#[tauri::command(async)]
fn open_project(app: AppHandle, path: String) -> Result<ProjectIndex, String> {
    let index = scan_project(Path::new(&path))?;
    allow_project_assets(&app, &index.root_path);
    Ok(index)
}

fn extract_sample_from_embedded_assets(app: &AppHandle) -> Option<PathBuf> {
    let data_dir = app.path().app_data_dir().ok()?;
    let target_dir = data_dir.join("sample-project");
    let marker = target_dir.join(".sample-v1");
    if marker.is_file() && target_dir.join("game").join("script.rpy").is_file() {
        return Some(strip_windows_verbatim_prefix(
            &target_dir.canonicalize().unwrap_or(target_dir),
        ));
    }

    let resolver = app.asset_resolver();
    let keys: Vec<String> = resolver
        .iter()
        .map(|(k, _)| k.to_string())
        .filter(|k| {
            let norm = k.trim_start_matches('/');
            norm.starts_with("sample-project/") && norm != "sample-project/manifest.json"
        })
        .collect();
    if keys.is_empty() {
        return None;
    }

    let mut extracted = 0usize;
    for key in keys {
        let norm = key.trim_start_matches('/');
        let Some(rel_raw) = norm.strip_prefix("sample-project/") else {
            continue;
        };
        let Ok(clean_rel) = sanitize_rel_path(rel_raw) else {
            continue;
        };
        // Fetch through AssetResolver::get so Brotli-compressed embedded assets are decompressed.
        let Some(asset) = resolver.get(key.clone()) else {
            continue;
        };
        let out_path = target_dir.join(&clean_rel);
        if let Some(parent) = out_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if fs::write(&out_path, &asset.bytes).is_ok() {
            extracted += 1;
        }
    }

    if extracted == 0 || !target_dir.join("game").is_dir() {
        return None;
    }
    let _ = fs::write(&marker, "v1\n");
    Some(strip_windows_verbatim_prefix(
        &target_dir.canonicalize().unwrap_or(target_dir),
    ))
}

fn find_bundled_sample_dir(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("sample-project"));
        candidates.push(res_dir.join("_up_").join("sample-project"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("sample-project"));
        candidates.push(cwd.join("..").join("sample-project"));
    }
    for cand in candidates {
        if cand.join("game").is_dir() {
            return Some(strip_windows_verbatim_prefix(
                &cand.canonicalize().unwrap_or(cand),
            ));
        }
    }
    extract_sample_from_embedded_assets(app)
}

fn ensure_writable_sample_copy(app: &AppHandle, source_dir: &Path) -> PathBuf {
    let Ok(data_dir) = app.path().app_data_dir() else {
        return source_dir.to_path_buf();
    };
    let target_dir = data_dir.join("sample-project");
    let src_canon = strip_windows_verbatim_prefix(
        &source_dir.canonicalize().unwrap_or_else(|_| source_dir.to_path_buf()),
    );
    let tgt_canon = strip_windows_verbatim_prefix(
        &target_dir.canonicalize().unwrap_or_else(|_| target_dir.clone()),
    );
    if src_canon.starts_with(&tgt_canon) {
        return src_canon;
    }
    let marker = target_dir.join(".sample-v1");
    if marker.is_file() && target_dir.join("game").join("script.rpy").is_file() {
        return strip_windows_verbatim_prefix(
            &target_dir.canonicalize().unwrap_or(target_dir),
        );
    }
    let mut copied = 0usize;
    for entry in walkdir::WalkDir::new(&src_canon)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let Ok(rel) = entry.path().strip_prefix(&src_canon) else {
            continue;
        };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let dest = target_dir.join(rel);
        if entry.file_type().is_dir() {
            let _ = fs::create_dir_all(&dest);
        } else if entry.file_type().is_file() {
            if let Some(parent) = dest.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if fs::copy(entry.path(), &dest).is_ok() {
                copied += 1;
            }
        }
    }
    if copied > 0 && target_dir.join("game").join("script.rpy").is_file() {
        let _ = fs::write(&marker, "v1\n");
        return strip_windows_verbatim_prefix(
            &target_dir.canonicalize().unwrap_or(target_dir),
        );
    }
    src_canon
}

#[tauri::command(async)]
fn open_sample_project(app: AppHandle) -> Result<ProjectIndex, String> {
    let _guard = lock_project_dirs();
    let bundled_dir = find_bundled_sample_dir(&app)
        .ok_or_else(|| "내장 샘플 프로젝트(sample-project)를 찾을 수 없습니다.".to_string())?;
    let sample_dir = ensure_writable_sample_copy(&app, &bundled_dir);
    let index = scan_project(&sample_dir)?;
    allow_project_assets(&app, &index.root_path);
    Ok(index)
}

fn resolve_safe_script_path(game_dir: &Path, rel_path: &str) -> Result<(String, PathBuf), String> {
    let clean_rel = sanitize_rel_path(rel_path)?;
    let game_canon = strip_windows_verbatim_prefix(
        &game_dir.canonicalize().map_err(|e| format!("게임 폴더 확인 실패: {e}"))?,
    );
    let full = game_canon.join(&clean_rel);
    // 아직 없는 폴더는 저장할 때 만들어지므로, 실제로 존재하는 가장 가까운 상위 경로까지 올라가 확인합니다.
    // (끊어진 링크도 존재하는 항목으로 보고 거부합니다.)
    let mut existing = full.as_path();
    while fs::symlink_metadata(existing).is_err() {
        existing = existing
            .parent()
            .ok_or_else(|| "파일 경로를 확인할 수 없습니다.".to_string())?;
    }
    let existing_canon = strip_windows_verbatim_prefix(
        &existing.canonicalize().map_err(|e| format!("파일 경로 확인 실패: {e}"))?,
    );
    if !existing_canon.starts_with(&game_canon) {
        return Err("프로젝트 game/ 폴더 외부 경로에는 접근할 수 없습니다.".to_string());
    }
    if existing == full {
        return Ok((clean_rel, existing_canon));
    }
    Ok((clean_rel, full))
}

const NON_UTF8_WARNING: &str = "UTF-8이 아닌 인코딩(예: CP949/EUC-KR) 바이트가 포함되어 읽기 전용으로 열었습니다. 원본 손상을 막기 위해 저장이 잠겨 있습니다. 외부 편집기에서 UTF-8로 변환한 뒤 다시 열어 주세요.";

#[tauri::command]
fn read_script_file(project_root: String, rel_path: String) -> Result<ScriptFilePayload, String> {
    let (_root, game_dir) = resolve_game_dir(Path::new(&project_root))?;
    let (clean_rel, full) = resolve_safe_script_path(&game_dir, &rel_path)?;
    let res = read_text_checked(&full)?;
    let blocks = parse_script(&res.content);
    let encoding_warning = if res.had_invalid_utf8 {
        Some(NON_UTF8_WARNING.to_string())
    } else {
        None
    };
    Ok(ScriptFilePayload {
        rel_path: clean_rel,
        content: res.content,
        blocks,
        encoding_warning,
        has_bom: res.has_bom,
        line_ending: res.line_ending,
        content_hash: Some(res.content_hash),
    })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn save_script_file(
    project_root: String,
    rel_path: String,
    content: String,
    line_ending: Option<String>,
    has_bom: Option<bool>,
    expected_hash: Option<String>,
    force: Option<bool>,
) -> Result<ScriptFilePayload, String> {
    let (_root, game_dir) = resolve_game_dir(Path::new(&project_root))?;
    let (clean_rel, full) = resolve_safe_script_path(&game_dir, &rel_path)?;
    let existing_bytes = match fs::read(&full) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("'{clean_rel}' 파일을 읽을 수 없어 저장을 중단했습니다: {e}")),
    };
    // Without `force`, a file that was opened from disk and is gone now needs the user's decision.
    if existing_bytes.is_none()
        && !force.unwrap_or(false)
        && expected_hash.as_deref().is_some_and(|s| !s.is_empty())
    {
        return Err(format!(
            "EXTERNAL_MISSING:디스크에서 '{clean_rel}' 파일을 찾을 수 없습니다."
        ));
    }
    if let Some(bytes) = existing_bytes.as_deref() {
        if content.contains('\u{FFFD}') && std::str::from_utf8(bytes).is_err() {
            return Err("UTF-8이 아닌 원본 파일을 깨진 문자(\u{FFFD})가 포함된 상태로 덮어쓸 수 없습니다. 먼저 원본 파일을 UTF-8로 변환해 주세요.".to_string());
        }
        if !force.unwrap_or(false) {
            if let Some(expected) = expected_hash.as_deref().filter(|s| !s.is_empty()) {
                let disk_hash = content_hash_bytes(bytes);
                if disk_hash != expected {
                    return Err(format!(
                        "EXTERNAL_CONFLICT:디스크의 '{clean_rel}' 파일이 외부에서 변경되었습니다."
                    ));
                }
            }
        }
    }
    let effective_le: &str = match line_ending.as_deref() {
        Some("crlf") => "crlf",
        Some("lf") => "lf",
        _ => existing_bytes
            .as_deref()
            .and_then(|b| std::str::from_utf8(b).ok())
            .map(detect_line_ending)
            .unwrap_or_else(|| detect_line_ending(&content)),
    };
    let effective_bom = has_bom.unwrap_or_else(|| {
        existing_bytes
            .as_deref()
            .map(|b| b.starts_with(&[0xEF, 0xBB, 0xBF]))
            .unwrap_or(false)
    });
    let disk_text = format_text_for_disk(&content, effective_le, effective_bom);
    write_text_atomic(&full, &disk_text)?;
    let new_hash = content_hash_bytes(disk_text.as_bytes());
    let clean_content = disk_text
        .strip_prefix('\u{feff}')
        .unwrap_or(&disk_text)
        .to_string();
    let blocks = parse_script(&clean_content);
    Ok(ScriptFilePayload {
        rel_path: clean_rel,
        content: clean_content,
        blocks,
        encoding_warning: None,
        has_bom: effective_bom,
        line_ending: effective_le.to_string(),
        content_hash: Some(new_hash),
    })
}

#[derive(Debug, Clone, Serialize)]
struct ImportedAssetsResult {
    added: Vec<String>,
    index: ProjectIndex,
}

#[tauri::command]
fn create_script_file(
    app: AppHandle,
    project_root: String,
    rel_path: String,
    content: String,
) -> Result<ScriptFilePayload, String> {
    let (root, game_dir) = resolve_game_dir(Path::new(&project_root))?;
    let mut sanitized = sanitize_rel_path(&rel_path)?;
    if !sanitized.to_lowercase().ends_with(".rpy") {
        sanitized.push_str(".rpy");
    }
    let (sanitized, full) = resolve_safe_script_path(&game_dir, &sanitized)?;
    if full.exists() {
        return Err(format!("이미 존재하는 파일입니다: {sanitized}"));
    }
    check_new_rel_path(&sanitized)?;
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("디렉터리를 생성할 수 없습니다: {e}"))?;
    }
    let line_ending = detect_line_ending(&content).to_string();
    let content_hash = content_hash_bytes(content.as_bytes());
    fs::write(&full, &content).map_err(|e| format!("파일 생성 실패: {e}"))?;
    allow_project_assets(&app, &root.to_string_lossy());
    let blocks = parse_script(&content);
    Ok(ScriptFilePayload {
        rel_path: sanitized,
        content,
        blocks,
        encoding_warning: None,
        has_bom: false,
        line_ending,
        content_hash: Some(content_hash),
    })
}

const ALLOWED_IMPORT_EXTS: [&str; 11] = [
    "png", "jpg", "jpeg", "webp", "avif", "svg", "ogg", "opus", "mp3", "wav", "flac",
];

/// Checks every source before anything is copied, so one bad file cannot leave a partial import.
fn validate_import_sources(source_paths: &[String]) -> Result<Vec<(&Path, &str)>, String> {
    source_paths
        .iter()
        .map(|raw_src| {
            let src = Path::new(raw_src);
            if !src.is_file() {
                return Err(format!("파일을 찾을 수 없습니다: {raw_src}"));
            }
            let ext = src
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_lowercase())
                .unwrap_or_default();
            if !ALLOWED_IMPORT_EXTS.contains(&ext.as_str()) {
                return Err(format!("지원하지 않는 에셋 형식입니다: {raw_src}"));
            }
            let file_name = src
                .file_name()
                .and_then(|s| s.to_str())
                .ok_or_else(|| format!("파일 이름을 읽을 수 없습니다: {raw_src}"))?;
            Ok((src, file_name))
        })
        .collect()
}

#[tauri::command]
fn import_asset_files(
    app: AppHandle,
    project_root: String,
    source_paths: Vec<String>,
    target_subdir: String,
) -> Result<ImportedAssetsResult, String> {
    let (root, game_dir) = resolve_game_dir(Path::new(&project_root))?;
    let clean_sub = if target_subdir.trim().is_empty() {
        String::new()
    } else {
        sanitize_rel_path(&target_subdir)?
    };
    let dest_dir = if clean_sub.is_empty() {
        game_dir.clone()
    } else {
        game_dir.join(&clean_sub)
    };
    let sources = validate_import_sources(&source_paths)?;
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("대상 폴더를 생성할 수 없습니다: {e}"))?;

    let mut added = Vec::new();
    for (src, file_name) in sources {
        let dest = unique_dest_path(&dest_dir, file_name);
        fs::copy(src, &dest).map_err(|e| format!("파일 복사 실패 ({file_name}): {e}"))?;
        let rel = dest
            .strip_prefix(&game_dir)
            .unwrap_or(&dest)
            .to_string_lossy()
            .replace('\\', "/");
        added.push(rel);
    }

    let index = scan_project(&root)?;
    allow_project_assets(&app, &index.root_path);
    Ok(ImportedAssetsResult { added, index })
}

#[tauri::command]
fn import_asset_bytes(
    app: AppHandle,
    project_root: String,
    target_subdir: String,
    files: Vec<ImportedAssetByte>,
) -> Result<ImportedAssetsResult, String> {
    let (added, index) =
        import_asset_bytes_to_project(Path::new(&project_root), &target_subdir, &files)?;
    allow_project_assets(&app, &index.root_path);
    Ok(ImportedAssetsResult { added, index })
}

#[tauri::command]
fn create_asset_folder(
    app: AppHandle,
    project_root: String,
    rel_folder: String,
) -> Result<AssetFolderResult, String> {
    let (folder, index) = create_asset_folder_in_project(Path::new(&project_root), &rel_folder)?;
    allow_project_assets(&app, &index.root_path);
    Ok(AssetFolderResult { folder, index })
}

#[tauri::command]
fn move_asset_file(
    app: AppHandle,
    project_root: String,
    from_rel: String,
    target_folder: String,
) -> Result<MovedAssetResult, String> {
    let (to, index) =
        move_asset_file_in_project(Path::new(&project_root), &from_rel, &target_folder)?;
    allow_project_assets(&app, &index.root_path);
    Ok(MovedAssetResult {
        from: from_rel,
        to,
        index,
    })
}

#[tauri::command]
fn import_font_bytes(
    project_root: String,
    file_name: String,
    base64_data: String,
) -> Result<String, String> {
    let bytes = decode_base64(&base64_data)?;
    import_font_bytes_to_project(Path::new(&project_root), &file_name, &bytes)
}

#[tauri::command]
fn parse_script_content(content: String) -> Vec<ScriptBlock> {
    parse_script(&content)
}

#[tauri::command]
fn apply_block_edit(
    rel_path: String,
    content: String,
    edit: BlockEditPatch,
) -> Result<ScriptFilePayload, String> {
    let updated = apply_edit_patch(&content, &edit)?;
    let blocks = parse_script(&updated);
    Ok(ScriptFilePayload {
        rel_path,
        content: updated.clone(),
        blocks,
        encoding_warning: None,
        has_bom: false,
        line_ending: detect_line_ending(&updated).to_string(),
        content_hash: None,
    })
}

#[tauri::command(async)]
fn compute_scene_state(
    project_root: String,
    content: String,
    cursor_line: usize,
) -> Result<SceneState, String> {
    let index = scan_project(Path::new(&project_root))?;
    Ok(evaluate_scene_state(&index, &content, cursor_line))
}

#[tauri::command(async)]
fn build_project_graph(project_root: String) -> Result<FlowGraph, String> {
    let index = scan_project(Path::new(&project_root))?;
    Ok(build_flow_graph(&index))
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<EditorSettings, String> {
    let guard = state.settings.lock().map_err(|_| "설정 락 획득 실패")?;
    Ok(guard.clone())
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: EditorSettings,
) -> Result<EditorSettings, String> {
    store_settings(&settings_path(&app)?, &settings)?;
    let mut guard = state.settings.lock().map_err(|_| "설정 락 획득 실패")?;
    *guard = settings.clone();
    Ok(settings)
}

#[tauri::command]
fn run_renpy_project(
    #[cfg_attr(target_os = "android", allow(unused_variables))] app: AppHandle,
    #[cfg_attr(target_os = "android", allow(unused_variables))] state: State<'_, AppState>,
    #[cfg_attr(target_os = "android", allow(unused_variables))] project_root: String,
    #[cfg_attr(target_os = "android", allow(unused_variables))] rust_accel_override: Option<bool>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        return Err(
            "Android 태블릿 버전에서는 Ren'Py 게임 직접 실행을 지원하지 않습니다. ZIP 백업 후 Windows PC에서 실행해 주세요."
                .to_string(),
        );
    }
    #[cfg(not(target_os = "android"))]
    {
        let mut settings = state
            .settings
            .lock()
            .map_err(|_| "설정 락 획득 실패")?
            .clone();
        if let Some(v) = rust_accel_override {
            settings.rust_accel_enabled = v;
        }
        state.runner.launch(app, &settings, &project_root, None)
    }
}

#[tauri::command]
fn lint_renpy_project(
    #[cfg_attr(target_os = "android", allow(unused_variables))] app: AppHandle,
    #[cfg_attr(target_os = "android", allow(unused_variables))] state: State<'_, AppState>,
    #[cfg_attr(target_os = "android", allow(unused_variables))] project_root: String,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        return Err(
            "Android 태블릿 버전에서는 Ren'Py Lint CLI를 지원하지 않습니다. ZIP 백업 후 Windows PC에서 검사해 주세요."
                .to_string(),
        );
    }
    #[cfg(not(target_os = "android"))]
    {
        let settings = state
            .settings
            .lock()
            .map_err(|_| "설정 락 획득 실패")?
            .clone();
        state
            .runner
            .launch(app, &settings, &project_root, Some("lint"))
    }
}

#[tauri::command]
fn stop_renpy_project(
    #[cfg_attr(target_os = "android", allow(unused_variables))] app: AppHandle,
    #[cfg_attr(target_os = "android", allow(unused_variables))] state: State<'_, AppState>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        state.runner.stop(&app)
    }
}

#[tauri::command(async)]
fn create_new_project(
    app: AppHandle,
    #[cfg_attr(target_os = "android", allow(unused_variables))] state: State<'_, AppState>,
    mut options: NewProjectOptions,
    #[cfg_attr(target_os = "android", allow(unused_variables))] use_sdk_generate_gui: bool,
) -> Result<ProjectIndex, String> {
    if cfg!(target_os = "android") || options.parent_dir.trim().is_empty() {
        let dir = managed_projects_dir(&app)?;
        options.parent_dir = dir.to_string_lossy().to_string();
    }
    let index = {
        let _guard = lock_project_dirs();
        let sample_dir = find_bundled_sample_dir(&app);
        scaffold_new_project(&options, sample_dir.as_deref())?
    };
    #[cfg(not(target_os = "android"))]
    if use_sdk_generate_gui {
        let settings = state
            .settings
            .lock()
            .map_err(|_| "설정 락 획득 실패")?
            .clone();
        if let Err(e) =
            run_sdk_generate_gui(&app, &settings, Path::new(&index.root_path), &options)
        {
            let _ = app.emit(
                "renpy-log",
                LogEvent {
                    stream: "stderr".into(),
                    line: format!("[새 프로젝트] {e}"),
                },
            );
        }
    }
    allow_project_assets(&app, &index.root_path);
    Ok(index)
}

#[tauri::command]
fn read_project_build_config(project_root: String) -> Result<ProjectBuildConfig, String> {
    core_read_build_config(Path::new(&project_root))
}

#[tauri::command]
fn save_project_build_config(
    project_root: String,
    config: ProjectBuildConfig,
) -> Result<ProjectBuildConfig, String> {
    core_update_build_config(Path::new(&project_root), &config)
}

#[tauri::command]
fn inspect_export_sdk(
    #[cfg_attr(target_os = "android", allow(unused_variables))] state: State<'_, AppState>,
    #[cfg_attr(target_os = "android", allow(unused_variables))] sdk_path_override: Option<String>,
) -> Result<SdkExportCapabilities, String> {
    #[cfg(target_os = "android")]
    {
        return Ok(SdkExportCapabilities {
            sdk_root: None,
            cli_executable: None,
            can_distribute_desktop: false,
            has_web_support: false,
            has_android_support: false,
            summary: "Android 태블릿 버전에서는 Ren'Py SDK 배포판 빌드를 실행할 수 없습니다. '소스 ZIP 내보내기'로 백업 후 Windows PC에서 빌드해 주세요.".to_string(),
        });
    }
    #[cfg(not(target_os = "android"))]
    {
        let settings = state
            .settings
            .lock()
            .map_err(|_| "설정 락 획득 실패")?
            .clone();
        Ok(inspect_sdk_capabilities(
            &settings,
            sdk_path_override.as_deref(),
        ))
    }
}

#[tauri::command]
fn export_renpy_game(
    #[cfg_attr(target_os = "android", allow(unused_variables))] app: AppHandle,
    #[cfg_attr(target_os = "android", allow(unused_variables))] state: State<'_, AppState>,
    #[cfg_attr(target_os = "android", allow(unused_variables))] request: ExportGameRequest,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        return Err(
            "Android 태블릿 버전에서는 SDK 배포판 빌드를 지원하지 않습니다. 소스 ZIP으로 내보낸 뒤 Windows PC에서 빌드해 주세요."
                .to_string(),
        );
    }
    #[cfg(not(target_os = "android"))]
    {
        let settings = state
            .settings
            .lock()
            .map_err(|_| "설정 락 획득 실패")?
            .clone();
        state.runner.launch_export_pipeline(app, &settings, request)
    }
}

#[tauri::command(async)]
fn export_project_zip(
    project_root: String,
    dest_zip_path: String,
    include_rpyc: bool,
) -> Result<ZipExportResult, String> {
    let dest = clean_path_str(&dest_zip_path);
    let report =
        export_project_zip_to_file_with_report(Path::new(&project_root), &dest, include_rpyc)?;
    Ok(ZipExportResult {
        output_path: dest.to_string_lossy().to_string(),
        file_count: report.file_count,
        size_bytes: report.size_bytes,
        warnings: report.warnings,
        sensitive_files: report.sensitive_files,
        skipped_links: report.skipped_links,
    })
}

#[tauri::command(async)]
fn list_export_artifacts(dest_dir: String) -> Result<Vec<ExportArtifactEntry>, String> {
    let dir = clean_path_str(&dest_dir);
    Ok(list_dir_artifacts(&dir))
}

#[tauri::command]
fn open_path_in_explorer(
    #[cfg_attr(target_os = "android", allow(unused_variables))] path: String,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        return Err("Android에서는 시스템 파일 탐색기 열기를 지원하지 않습니다.".to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        let raw = clean_path_str(&path);
        if !raw.exists() {
            return Err(format!("경로가 존재하지 않습니다: {}", raw.display()));
        }
        let dir = if raw.is_file() {
            raw.parent().unwrap_or(&raw).to_path_buf()
        } else {
            raw
        };
        #[cfg(windows)]
        {
            let win_dir = dir.to_string_lossy().replace('/', "\\");
            Command::new("explorer.exe")
                .arg(win_dir)
                .spawn()
                .map_err(|e| format!("탐색기 열기 실패: {e}"))?;
        }
        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .arg(&dir)
                .spawn()
                .map_err(|e| format!("Finder 열기 실패: {e}"))?;
        }
        #[cfg(all(not(windows), not(target_os = "macos")))]
        {
            Command::new("xdg-open")
                .arg(&dir)
                .spawn()
                .map_err(|e| format!("폴더 열기 실패: {e}"))?;
        }
        Ok(())
    }
}

#[tauri::command]
fn list_drafts(project_root: String, group: String) -> Result<Vec<String>, String> {
    renpy_editor_core::drafts::list_drafts(Path::new(&project_root), &group)
}

#[tauri::command]
fn write_draft(project_root: String, group: String, id: String, body: Option<String>) -> Result<(), String> {
    renpy_editor_core::drafts::write_draft(Path::new(&project_root), &group, &id, body.as_deref())
}

#[tauri::command]
fn read_project_gui_design(project_root: String) -> Result<GuiDesignLoadResult, String> {
    core_read_gui_design(Path::new(&project_root))
}

#[tauri::command]
fn apply_project_gui_design(
    app: AppHandle,
    project_root: String,
    request: ApplyGuiDesignRequest,
) -> Result<ApplyGuiDesignResult, String> {
    let result = core_apply_gui_design(Path::new(&project_root), &request)?;
    if let Ok((root, _)) = resolve_game_dir(Path::new(&project_root)) {
        allow_project_assets(&app, &root.to_string_lossy());
    }
    Ok(result)
}

#[tauri::command]
fn restore_project_gui_backup(project_root: String) -> Result<Vec<String>, String> {
    core_restore_gui_backup(Path::new(&project_root))
}

#[tauri::command]
fn import_project_font(project_root: String, source_path: String) -> Result<String, String> {
    core_import_project_font(Path::new(&project_root), Path::new(&source_path))
}

#[tauri::command]
fn write_binary_file(dest_path: String, base64_data: String) -> Result<u64, String> {
    let bytes = decode_base64(&base64_data)?;
    let dest = clean_path_str(&dest_path);
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("저장 폴더를 생성할 수 없습니다: {e}"))?;
        }
    }
    fs::write(&dest, &bytes).map_err(|e| format!("파일 저장 실패: {e}"))?;
    Ok(bytes.len() as u64)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let initial_settings = load_settings_from_disk(app.handle());
            app.manage(AppState {
                settings: Mutex::new(initial_settings),
                runner: RenpyRunner::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_runtime_capabilities,
            list_managed_projects,
            import_project_zip,
            export_project_zip_base64,
            delete_managed_project,
            open_project,
            open_sample_project,
            read_script_file,
            save_script_file,
            create_script_file,
            import_asset_files,
            import_asset_bytes,
            create_asset_folder,
            move_asset_file,
            import_font_bytes,
            parse_script_content,
            apply_block_edit,
            compute_scene_state,
            build_project_graph,
            get_settings,
            runner::check_engine,
            save_settings,
            run_renpy_project,
            lint_renpy_project,
            stop_renpy_project,
            create_new_project,
            read_project_build_config,
            save_project_build_config,
            inspect_export_sdk,
            export_renpy_game,
            export_project_zip,
            list_export_artifacts,
            open_path_in_explorer,
            list_drafts,
            write_draft,
            read_project_gui_design,
            apply_project_gui_design,
            restore_project_gui_backup,
            import_project_font,
            write_binary_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            // 앱을 닫으면 실행 중인 게임·빌드 프로세스도 함께 종료합니다.
            if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
                if let Some(state) = app.try_state::<AppState>() {
                    let _ = state.runner.kill_current();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_util::temp_dir;

    #[test]
    fn safe_script_path_allows_new_nested_folders() {
        let tmp = temp_dir("safe_path");
        let game = tmp.join("game");
        fs::create_dir_all(&game).unwrap();
        fs::write(game.join("script.rpy"), "").unwrap();
        let canon = strip_windows_verbatim_prefix(&game.canonicalize().unwrap());
        let (rel, full) = resolve_safe_script_path(&game, "a/b/new.rpy").unwrap();
        assert_eq!((rel.as_str(), full), ("a/b/new.rpy", canon.join("a/b/new.rpy")));
        assert_eq!(resolve_safe_script_path(&game, "script.rpy").unwrap().1, canon.join("script.rpy"));
        assert!(resolve_safe_script_path(&game, "../x.rpy").is_err());
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn safe_script_path_rejects_links_leaving_game() {
        use std::os::unix::fs::symlink;
        let tmp = temp_dir("safe_link");
        let (game, outside) = (tmp.join("game"), tmp.join("outside"));
        fs::create_dir_all(game.join("real")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        symlink(&outside, game.join("link")).unwrap();
        symlink(tmp.join("missing"), game.join("dangling")).unwrap();
        symlink(game.join("real"), game.join("inner")).unwrap();
        assert!(resolve_safe_script_path(&game, "link/x.rpy").is_err());
        // 바로 위 폴더가 아직 없어도 상위 링크가 game/ 밖을 가리키면 거부합니다.
        assert!(resolve_safe_script_path(&game, "link/new/deep/x.rpy").is_err());
        assert!(resolve_safe_script_path(&game, "dangling/x.rpy").is_err());
        assert!(resolve_safe_script_path(&game, "inner/new/x.rpy").is_ok());
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn saving_a_deleted_script_asks_before_recreating_it() {
        let tmp = temp_dir("save_missing");
        fs::create_dir_all(tmp.join("game")).unwrap();
        let root = tmp.to_string_lossy().to_string();
        let save = |hash: Option<&str>, force: bool| {
            let hash = hash.map(str::to_string);
            save_script_file(root.clone(), "a/new.rpy".into(), "label x:\n".into(), None, None, hash, Some(force))
        };
        let err = save(Some("deadbeef"), false).unwrap_err();
        assert!(err.starts_with("EXTERNAL_MISSING:"), "{err}");
        assert!(!tmp.join("game/a").exists());
        save(Some("deadbeef"), true).unwrap();
        assert!(tmp.join("game/a/new.rpy").is_file());
        fs::remove_dir_all(tmp.join("game/a")).unwrap();
        // A file that never came from disk is simply written.
        save(None, false).unwrap();
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn import_sources_are_all_validated_first() {
        let tmp = temp_dir("import_src");
        let paths: Vec<String> = ["a.png", "b.OGG", "c.gif"]
            .iter()
            .map(|n| {
                let p = tmp.join(n);
                fs::write(&p, b"x").unwrap();
                p.to_string_lossy().to_string()
            })
            .collect();
        let ok = validate_import_sources(&paths[..2]).unwrap();
        assert_eq!(ok.iter().map(|(_, n)| *n).collect::<Vec<_>>(), ["a.png", "b.OGG"]);
        assert!(validate_import_sources(&paths).unwrap_err().contains("c.gif"));
        let missing = [paths[0].clone(), tmp.join("none.png").to_string_lossy().to_string()];
        assert!(validate_import_sources(&missing).is_err());
        fs::remove_dir_all(&tmp).unwrap();
    }
}
