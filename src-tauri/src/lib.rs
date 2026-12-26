mod runner;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use renpy_editor_core::{
    apply_edit_patch, build_flow_graph, evaluate_scene_state, parse_script, read_text_lossy,
    resolve_game_dir, sanitize_rel_path, scan_project, strip_windows_verbatim_prefix,
    unique_dest_path, BlockEditPatch, FlowGraph, ProjectIndex, SceneState, ScriptBlock,
};
use runner::{EditorSettings, RenpyRunner};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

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

#[tauri::command]
fn open_sample_project(app: AppHandle) -> Result<ProjectIndex, String> {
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
            let canonical = strip_windows_verbatim_prefix(&cand.canonicalize().unwrap_or(cand));
            let index = scan_project(&canonical)?;
            allow_project_assets(&app, &index.root_path);
            return Ok(index);
        }
    }
    Err("내장 샘플 프로젝트(sample-project)를 찾을 수 없습니다.".to_string())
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
