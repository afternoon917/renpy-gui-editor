mod runner;

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use renpy_editor_core::{
    apply_edit_patch, apply_project_gui_design as core_apply_gui_design, build_flow_graph,
    decode_base64, evaluate_scene_state, import_project_font as core_import_project_font,
    parse_script, read_project_build_config as core_read_build_config,
    read_project_gui_design as core_read_gui_design, read_text_lossy, resolve_game_dir,
    restore_project_gui_backup as core_restore_gui_backup, sanitize_rel_path,
    scaffold_new_project, scan_project, strip_windows_verbatim_prefix, unique_dest_path,
    update_project_build_config as core_update_build_config, ApplyGuiDesignRequest,
    ApplyGuiDesignResult, BlockEditPatch, FlowGraph, GuiDesignLoadResult, NewProjectOptions,
    ProjectBuildConfig, ProjectIndex, SceneState, ScriptBlock,
};
use runner::{
    clean_path_str, inspect_sdk_capabilities, list_dir_artifacts, run_sdk_generate_gui,
    EditorSettings, ExportArtifactEntry, ExportGameRequest, RenpyRunner, SdkExportCapabilities,
    ZipExportResult,
};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

struct AppState {
    settings: Mutex<EditorSettings>,
    runner: RenpyRunner,
}

#[derive(Debug, Clone, Serialize)]
struct ScriptFilePayload {
    rel_path: String,
    content: String,
    blocks: Vec<ScriptBlock>,
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    let _ = fs::create_dir_all(&dir);
    Some(dir.join("settings.json"))
}

fn load_settings_from_disk(app: &AppHandle) -> EditorSettings {
    if let Some(p) = settings_path(app) {
        if let Ok(raw) = fs::read_to_string(&p) {
            if let Ok(s) = serde_json::from_str::<EditorSettings>(&raw) {
                return s;
            }
        }
    }
    EditorSettings::default()
}

fn allow_project_assets(app: &AppHandle, root: &str) {
    let _ = app
        .asset_protocol_scope()
        .allow_directory(Path::new(root), true);
}

#[tauri::command]
fn open_project(app: AppHandle, path: String) -> Result<ProjectIndex, String> {
    let index = scan_project(Path::new(&path))?;
    allow_project_assets(&app, &index.root_path);
    Ok(index)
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
            return Some(strip_windows_verbatim_prefix(&cand.canonicalize().unwrap_or(cand)));
        }
    }
    None
}

#[tauri::command]
fn open_sample_project(app: AppHandle) -> Result<ProjectIndex, String> {
    let sample_dir = find_bundled_sample_dir(&app)
        .ok_or_else(|| "내장 샘플 프로젝트(sample-project)를 찾을 수 없습니다.".to_string())?;
    let index = scan_project(&sample_dir)?;
    allow_project_assets(&app, &index.root_path);
    Ok(index)
}

#[tauri::command]
fn read_script_file(project_root: String, rel_path: String) -> Result<ScriptFilePayload, String> {
    let (_root, game_dir) = resolve_game_dir(Path::new(&project_root))?;
    let full = game_dir.join(&rel_path);
    let content = read_text_lossy(&full)?;
    let blocks = parse_script(&content);
    Ok(ScriptFilePayload {
        rel_path,
        content,
        blocks,
    })
}

#[tauri::command]
fn save_script_file(
    project_root: String,
    rel_path: String,
    content: String,
) -> Result<ScriptFilePayload, String> {
    let (_root, game_dir) = resolve_game_dir(Path::new(&project_root))?;
    let full = game_dir.join(&rel_path);
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("디렉터리를 생성할 수 없습니다: {e}"))?;
    }
    fs::write(&full, &content).map_err(|e| format!("파일 저장 실패: {e}"))?;
    let blocks = parse_script(&content);
    Ok(ScriptFilePayload {
        rel_path,
        content,
        blocks,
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
    let full = game_dir.join(&sanitized);
    if full.exists() {
        return Err(format!("이미 존재하는 파일입니다: {sanitized}"));
    }
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("디렉터리를 생성할 수 없습니다: {e}"))?;
    }
    fs::write(&full, &content).map_err(|e| format!("파일 생성 실패: {e}"))?;
    allow_project_assets(&app, &root.to_string_lossy());
    let blocks = parse_script(&content);
    Ok(ScriptFilePayload {
        rel_path: sanitized,
        content,
        blocks,
    })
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
    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("대상 폴더를 생성할 수 없습니다: {e}"))?;

    let allowed_exts = [
        "png", "jpg", "jpeg", "webp", "avif", "svg", "ogg", "opus", "mp3", "wav", "flac",
    ];
    let mut added = Vec::new();
    for raw_src in source_paths {
        let src = Path::new(&raw_src);
        if !src.is_file() {
            return Err(format!("파일을 찾을 수 없습니다: {raw_src}"));
        }
        let ext = src
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();
        if !allowed_exts.contains(&ext.as_str()) {
            return Err(format!("지원하지 않는 에셋 형식입니다: {raw_src}"));
        }
        let file_name = src
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| format!("파일 이름을 읽을 수 없습니다: {raw_src}"))?;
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
        content: updated,
        blocks,
    })
}

#[tauri::command]
fn compute_scene_state(
    project_root: String,
    content: String,
    cursor_line: usize,
) -> Result<SceneState, String> {
    let index = scan_project(Path::new(&project_root))?;
    Ok(evaluate_scene_state(&index, &content, cursor_line))
}

#[tauri::command]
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
    if let Some(p) = settings_path(&app) {
        let json = serde_json::to_string_pretty(&settings)
            .map_err(|e| format!("설정 직렬화 실패: {e}"))?;
        let _ = fs::write(p, json);
    }
    let mut guard = state.settings.lock().map_err(|_| "설정 락 획득 실패")?;
    *guard = settings.clone();
    Ok(settings)
}

#[tauri::command]
fn run_renpy_project(
    app: AppHandle,
    state: State<'_, AppState>,
    project_root: String,
    rust_accel_override: Option<bool>,
) -> Result<(), String> {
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

#[tauri::command]
fn lint_renpy_project(
    app: AppHandle,
    state: State<'_, AppState>,
    project_root: String,
) -> Result<(), String> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| "설정 락 획득 실패")?
        .clone();
    state
        .runner
        .launch(app, &settings, &project_root, Some("lint"))
}

#[tauri::command]
fn stop_renpy_project(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.runner.stop(&app)
}

#[tauri::command]
fn create_new_project(
    app: AppHandle,
    state: State<'_, AppState>,
    options: NewProjectOptions,
    use_sdk_generate_gui: bool,
) -> Result<ProjectIndex, String> {
    let sample_dir = find_bundled_sample_dir(&app);
    let index = scaffold_new_project(&options, sample_dir.as_deref())?;
    if use_sdk_generate_gui {
        let settings = state
            .settings
            .lock()
            .map_err(|_| "설정 락 획득 실패")?
            .clone();
        let _ = run_sdk_generate_gui(&app, &settings, Path::new(&index.root_path), &options);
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
    state: State<'_, AppState>,
    sdk_path_override: Option<String>,
) -> Result<SdkExportCapabilities, String> {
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

#[tauri::command]
fn export_renpy_game(
    app: AppHandle,
    state: State<'_, AppState>,
    request: ExportGameRequest,
) -> Result<(), String> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| "설정 락 획득 실패")?
        .clone();
    state.runner.launch_export_pipeline(app, &settings, request)
}

fn should_skip_zip_entry(entry: &walkdir::DirEntry, root: &Path, include_rpyc: bool) -> bool {
    if entry.path() == root {
        return false;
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

#[tauri::command]
fn export_project_zip(
    project_root: String,
    dest_zip_path: String,
    include_rpyc: bool,
) -> Result<ZipExportResult, String> {
    let (root, _) = resolve_game_dir(Path::new(&project_root))?;
    let root_canon = strip_windows_verbatim_prefix(&root.canonicalize().unwrap_or_else(|_| root.clone()));
    let dest = clean_path_str(&dest_zip_path);
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("저장 폴더를 생성할 수 없습니다: {e}"))?;
        }
    }
    let dest_canon = {
        let parent_canon = dest
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .and_then(|p| p.canonicalize().ok())
            .map(|p| strip_windows_verbatim_prefix(&p));
        match (parent_canon, dest.file_name()) {
            (Some(p), Some(n)) => p.join(n),
            _ => dest.clone(),
        }
    };

    let zip_file = File::create(&dest).map_err(|e| format!("ZIP 파일을 만들 수 없습니다: {e}"))?;
    let mut writer = ZipWriter::new(zip_file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let prefix = root_canon
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("renpy_project");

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
        let path_canon = strip_windows_verbatim_prefix(&path.canonicalize().unwrap_or_else(|_| path.to_path_buf()));
        if path_canon == dest_canon {
            continue;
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
    let size_bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(ZipExportResult {
        output_path: dest.to_string_lossy().to_string(),
        file_count,
        size_bytes,
    })
}

#[tauri::command]
fn list_export_artifacts(dest_dir: String) -> Result<Vec<ExportArtifactEntry>, String> {
    let dir = clean_path_str(&dest_dir);
    Ok(list_dir_artifacts(&dir))
}

#[tauri::command]
fn open_path_in_explorer(path: String) -> Result<(), String> {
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
        Command::new("explorer.exe")
            .arg(&dir)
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
            open_project,
            open_sample_project,
            read_script_file,
            save_script_file,
            create_script_file,
            import_asset_files,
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
            read_project_gui_design,
            apply_project_gui_design,
            restore_project_gui_backup,
            import_project_font,
            write_binary_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
