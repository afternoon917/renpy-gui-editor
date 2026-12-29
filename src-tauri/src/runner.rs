#![cfg_attr(target_os = "android", allow(dead_code, unused_imports))]

use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use renpy_editor_core::{strip_windows_verbatim_prefix, NewProjectOptions};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use walkdir::WalkDir;

pub fn clean_path_str(raw: &str) -> PathBuf {
    let trimmed = raw.trim().trim_matches('"');
    strip_windows_verbatim_prefix(Path::new(trimmed))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditorSettings {
    /// "rust_loader" (renpy-rust-loader checkout via uv/python) or "sdk_exe" (renpy.exe / renpy.sh)
    pub engine_mode: String,
    /// Path to renpy-rust-loader repo root (containing renpy.py)
    pub rust_loader_dir: String,
    /// Optional explicit python executable (empty = use `uv run python`)
    pub python_exe: String,
    /// Path to standard Ren'Py SDK executable (renpy.exe / renpy.sh) or SDK folder
    pub sdk_exe_path: String,
    pub rust_accel_enabled: bool,
    pub rpyc_prefetch_enabled: bool,
}

impl Default for EditorSettings {
    fn default() -> Self {
        Self {
            engine_mode: "rust_loader".to_string(),
            rust_loader_dir: String::new(),
            python_exe: String::new(),
            sdk_exe_path: String::new(),
            rust_accel_enabled: true,
            rpyc_prefetch_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LogEvent {
    pub stream: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExitEvent {
    pub code: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SdkExportCapabilities {
    pub sdk_root: Option<String>,
    pub cli_executable: Option<String>,
    pub can_distribute_desktop: bool,
    pub has_web_support: bool,
    pub has_android_support: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportGameRequest {
    pub project_root: String,
    pub destination_dir: String,
    pub sdk_path_override: Option<String>,
    pub packages: Vec<String>,
    pub build_web: bool,
    pub build_android: bool,
    pub android_bundle: bool,
    pub run_lint_first: bool,
    pub run_add_from: bool,
    pub no_archive: bool,
    pub no_update: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportArtifactEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportDoneEvent {
    pub success: bool,
    pub code: Option<i32>,
    pub destination_dir: String,
    pub artifacts: Vec<ExportArtifactEntry>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZipExportResult {
    pub output_path: String,
    pub file_count: usize,
    pub size_bytes: u64,
}

/// Walks up up to 3 parent directories from an SDK folder or executable path to locate the SDK root.
pub fn resolve_sdk_root(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let start = clean_path_str(trimmed);
    if !start.exists() {
        return None;
    }
    let mut cur = if start.is_dir() {
        start
    } else {
        start.parent()?.to_path_buf()
    };
    for _ in 0..4 {
        if cur.join("renpy.py").is_file() && cur.join("launcher").is_dir() {
            return Some(cur);
        }
        cur = match cur.parent() {
            Some(p) => p.to_path_buf(),
            None => break,
        };
    }
    None
}

/// Prefer SDK's embedded Python interpreter on Windows so stdout/stderr stream reliably.
pub fn resolve_sdk_cli_entry(sdk_root: &Path) -> Result<(PathBuf, Vec<String>), String> {
    let renpy_py = sdk_root.join("renpy.py");
    #[cfg(windows)]
    {
        let x64_py = sdk_root.join("lib").join("py3-windows-x86_64").join("python.exe");
        if x64_py.is_file() && renpy_py.is_file() {
            return Ok((
                x64_py,
                vec!["-X".into(), "utf8".into(), renpy_py.to_string_lossy().to_string()],
            ));
        }
        if let Ok(entries) = fs::read_dir(sdk_root.join("lib")) {
            for entry in entries.filter_map(|e| e.ok()) {
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if name.starts_with("py3-windows-") {
                    let cand = entry.path().join("python.exe");
                    if cand.is_file() && renpy_py.is_file() {
                        return Ok((
                            cand,
                            vec!["-X".into(), "utf8".into(), renpy_py.to_string_lossy().to_string()],
                        ));
                    }
                }
            }
        }
        let renpy_exe = sdk_root.join("renpy.exe");
        if renpy_exe.is_file() {
            return Ok((renpy_exe, Vec::new()));
        }
    }
    #[cfg(not(windows))]
    {
        let renpy_sh = sdk_root.join("renpy.sh");
        if renpy_sh.is_file() {
            return Ok((renpy_sh, Vec::new()));
        }
        if let Ok(entries) = fs::read_dir(sdk_root.join("lib")) {
            for entry in entries.filter_map(|e| e.ok()) {
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if name.starts_with("py3-linux-") || name.starts_with("py3-mac-") {
                    let cand = entry.path().join("python");
                    if cand.is_file() && renpy_py.is_file() {
                        return Ok((
                            cand,
                            vec!["-X".into(), "utf8".into(), renpy_py.to_string_lossy().to_string()],
                        ));
                    }
                }
            }
        }
    }
    Err(format!(
        "SDK에서 실행 가능한 CLI 진입점을 찾지 못했습니다: {}",
        sdk_root.display()
    ))
}

pub fn inspect_sdk_capabilities(
    settings: &EditorSettings,
    sdk_override: Option<&str>,
) -> SdkExportCapabilities {
    let candidate = sdk_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let s = settings.sdk_exe_path.trim();
            if s.is_empty() { None } else { Some(s) }
        });

    if let Some(raw) = candidate {
        if let Some(sdk_root) = resolve_sdk_root(raw) {
            let has_lib = sdk_root.join("lib").is_dir();
            let cli_entry = resolve_sdk_cli_entry(&sdk_root).ok();
            let can_distribute_desktop =
                sdk_root.join("launcher").is_dir() && sdk_root.join("renpy.py").is_file() && has_lib && cli_entry.is_some();
            let has_web_support = sdk_root.join("web").is_dir();
            let has_android_support = sdk_root.join("rapt").is_dir();
            let summary = if can_distribute_desktop {
                let mut extras = Vec::new();
                if has_web_support {
                    extras.push("Web");
                }
                if has_android_support {
                    extras.push("Android");
                }
                if extras.is_empty() {
                    format!("Ren'Py SDK 감지됨 (데스크톱 배포 가능) · {}", sdk_root.display())
                } else {
                    format!(
                        "Ren'Py SDK 감지됨 (데스크톱 + {}) · {}",
                        extras.join(" + "),
                        sdk_root.display()
                    )
                }
            } else {
                format!(
                    "SDK 폴더를 찾았지만 lib/ 런타임 또는 실행 파일이 없어 배포 빌드를 할 수 없습니다: {}",
                    sdk_root.display()
                )
            };
            return SdkExportCapabilities {
                sdk_root: Some(sdk_root.to_string_lossy().to_string()),
                cli_executable: cli_entry.map(|(exe, _)| exe.to_string_lossy().to_string()),
                can_distribute_desktop,
                has_web_support,
                has_android_support,
                summary,
            };
        }
        return SdkExportCapabilities {
            sdk_root: None,
            cli_executable: None,
            can_distribute_desktop: false,
            has_web_support: false,
            has_android_support: false,
            summary: format!("지정한 경로에서 유효한 Ren'Py SDK(renpy.py + launcher/)를 찾지 못했습니다: {raw}"),
        };
    }

    if !settings.rust_loader_dir.trim().is_empty() {
        return SdkExportCapabilities {
            sdk_root: None,
            cli_executable: None,
            can_distribute_desktop: false,
            has_web_support: false,
            has_android_support: false,
            summary: "renpy-rust-loader 소스 체크아웃에는 배포용 플랫폼 런타임(lib/)이 포함되어 있지 않습니다. 내보내기를 위해 공식 Ren'Py SDK 폴더를 지정해 주세요.".to_string(),
        };
    }

    SdkExportCapabilities {
        sdk_root: None,
        cli_executable: None,
        can_distribute_desktop: false,
        has_web_support: false,
        has_android_support: false,
        summary: "배포용 Ren'Py SDK 폴더를 선택하면 Windows/macOS/Linux/웹/Android 배포판을 바로 빌드할 수 있습니다.".to_string(),
    }
}

fn dir_size(path: &Path) -> u64 {
    WalkDir::new(path)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok().map(|m| m.len()))
        .sum()
}

pub fn list_dir_artifacts(dest_dir: &Path) -> Vec<ExportArtifactEntry> {
    if !dest_dir.is_dir() {
        return Vec::new();
    }
    let mut items = Vec::new();
    if let Ok(entries) = fs::read_dir(dest_dir) {
        for entry in entries.filter_map(|e| e.ok()) {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let size_bytes = if p.is_file() {
                entry.metadata().map(|m| m.len()).unwrap_or(0)
            } else if p.is_dir() {
                dir_size(&p)
            } else {
                continue;
            };
            items.push(ExportArtifactEntry {
                name,
                path: p.to_string_lossy().to_string(),
                size_bytes,
            });
        }
    }
    items.sort_by_key(|a| a.name.to_lowercase());
    items
}

pub struct RenpyRunner {
    child: Arc<Mutex<Option<(u64, Child)>>>,
    run_id: Arc<std::sync::atomic::AtomicU64>,
    cancelled: Arc<AtomicBool>,
}

impl Default for RenpyRunner {
    fn default() -> Self {
        Self {
            child: Arc::new(Mutex::new(None)),
            run_id: Arc::new(std::sync::atomic::AtomicU64::new(0)),
            cancelled: Arc::new(AtomicBool::new(false)),
        }
    }
}

fn spawn_lossy_reader<R: std::io::Read + Send + 'static>(app: AppHandle, stream: &'static str, reader: R) {
    thread::spawn(move || {
        let mut buf_reader = BufReader::new(reader);
        let mut buf: Vec<u8> = Vec::new();
        loop {
            buf.clear();
            match buf_reader.read_until(b'\n', &mut buf) {
                Ok(0) => break,
                Ok(_) => {
                    while matches!(buf.last(), Some(b'\n') | Some(b'\r')) {
                        buf.pop();
                    }
                    let line = String::from_utf8_lossy(&buf).into_owned();
                    let _ = app.emit("renpy-log", LogEvent { stream: stream.into(), line });
                }
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
    });
}

fn spawn_pipe_forwarders(app: &AppHandle, child: &mut Child) {
    if let Some(stdout) = child.stdout.take() {
        spawn_lossy_reader(app.clone(), "stdout", stdout);
    }
    if let Some(stderr) = child.stderr.take() {
        spawn_lossy_reader(app.clone(), "stderr", stderr);
    }
}

fn apply_no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

impl RenpyRunner {
    pub fn stop(&self, app: &AppHandle) -> Result<(), String> {
        self.cancelled.store(true, Ordering::SeqCst);
        self.run_id.fetch_add(1, Ordering::SeqCst);
        let mut guard = self.child.lock().map_err(|_| "실행기 락 획득 실패")?;
        if let Some((_id, mut child)) = guard.take() {
            let pid = child.id();
            #[cfg(windows)]
            {
                let mut kill_cmd = Command::new("taskkill");
                kill_cmd
                    .args(["/PID", &pid.to_string(), "/T", "/F"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                apply_no_window(&mut kill_cmd);
                let _ = kill_cmd.status();
            }
            #[cfg(not(windows))]
            {
                let _ = pid;
                let _ = child.kill();
            }
            let _ = child.wait();
            let _ = app.emit(
                "renpy-log",
                LogEvent {
                    stream: "system".into(),
                    line: "실행 중인 Ren'Py 프로세스를 중지했습니다.".into(),
                },
            );
        }
        Ok(())
    }

    pub fn launch(
        &self,
        app: AppHandle,
        settings: &EditorSettings,
        project_root: &str,
        subcommand: Option<&str>,
    ) -> Result<(), String> {
        self.stop(&app)?;
        let my_run_id = self.run_id.fetch_add(1, Ordering::SeqCst) + 1;
        self.cancelled.store(false, Ordering::SeqCst);

        let clean_project_root = clean_path_str(project_root);

        let mut cmd = if settings.engine_mode == "sdk_exe" {
            if settings.sdk_exe_path.trim().is_empty() {
                return Err(
                    "엔진 설정에서 Ren'Py SDK 실행 파일(renpy.exe) 경로를 먼저 지정해 주세요."
                        .to_string(),
                );
            }
            let mut exe_path = clean_path_str(&settings.sdk_exe_path);
            if !exe_path.exists() {
                return Err(format!(
                    "지정한 Ren'Py 실행 파일을 찾을 수 없습니다: {}",
                    exe_path.display()
                ));
            }
            if exe_path.is_dir() {
                #[cfg(windows)]
                let candidate = exe_path.join("renpy.exe");
                #[cfg(not(windows))]
                let candidate = exe_path.join("renpy.sh");
                if candidate.is_file() {
                    exe_path = candidate;
                } else {
                    return Err(format!(
                        "폴더가 아니라 실행 파일(renpy.exe) 경로를 지정해 주세요: {}",
                        exe_path.display()
                    ));
                }
            }
            let mut c = Command::new(&exe_path);
            c.arg(&clean_project_root);
            if let Some(sub) = subcommand {
                c.arg(sub);
            }
            c
        } else {
            let dir_raw = settings.rust_loader_dir.trim();
            if dir_raw.is_empty() {
                return Err(
                    "엔진 설정에서 renpy-rust-loader 폴더 경로 또는 Ren'Py SDK 실행 파일(renpy.exe)을 먼저 지정해 주세요."
                        .to_string(),
                );
            }
            let dir = clean_path_str(dir_raw);
            let renpy_py = dir.join("renpy.py");
            if !renpy_py.exists() {
                return Err(format!("renpy.py를 찾을 수 없습니다: {}", renpy_py.display()));
            }
            let mut c = if !settings.python_exe.trim().is_empty() {
                let py_exe = clean_path_str(&settings.python_exe);
                let mut py = Command::new(&py_exe);
                py.args(["-X", "utf8"]);
                py.arg(&renpy_py);
                py.arg(&clean_project_root);
                py
            } else {
                let mut uv = Command::new("uv");
                uv.args(["run", "python", "-X", "utf8"]);
                uv.arg(&renpy_py);
                uv.arg(&clean_project_root);
                uv
            };
            if let Some(sub) = subcommand {
                c.arg(sub);
            }
            c.current_dir(&dir);
            c.env(
                "RENPY_RUST_DISABLE",
                if settings.rust_accel_enabled { "0" } else { "1" },
            );
            c.env(
                "RENPY_RUST_RPYC_PREFETCH",
                if settings.rpyc_prefetch_enabled { "1" } else { "0" },
            );
            c
        };

        let label = subcommand.unwrap_or("run");
        let _ = app.emit(
            "renpy-log",
            LogEvent {
                stream: "system".into(),
                line: format!(
                    "[Ren'Py Studio] 실행 시작 ({label}) — mode={}, rust_accel={}, project={}",
                    settings.engine_mode,
                    settings.rust_accel_enabled,
                    clean_project_root.display()
                ),
            },
        );

        apply_no_window(&mut cmd);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Ren'Py 실행에 실패했습니다: {e}"))?;

        spawn_pipe_forwarders(&app, &mut child);

        let slot = Arc::clone(&self.child);
        let run_id_ref = Arc::clone(&self.run_id);
        {
            let mut guard = slot.lock().map_err(|_| "실행기 락 획득 실패")?;
            *guard = Some((my_run_id, child));
        }

        thread::spawn(move || loop {
            if run_id_ref.load(Ordering::SeqCst) != my_run_id {
                break;
            }
            let done_code = {
                let Ok(mut guard) = slot.lock() else {
                    break;
                };
                match guard.as_mut() {
                    Some((id, c)) if *id == my_run_id => match c.try_wait() {
                        Ok(Some(status)) => {
                            let _ = guard.take();
                            Some(status.code())
                        }
                        Ok(None) => None,
                        Err(_) => {
                            let _ = guard.take();
                            Some(None)
                        }
                    },
                    _ => break,
                }
            };
            if let Some(code) = done_code {
                if run_id_ref.load(Ordering::SeqCst) != my_run_id {
                    break;
                }
                let _ = app.emit("renpy-exit", ExitEvent { code });
                let _ = app.emit(
                    "renpy-log",
                    LogEvent {
                        stream: "system".into(),
                        line: format!("[Ren'Py Studio] 프로세스 종료 (code={code:?})"),
                    },
                );
                break;
            }
            thread::sleep(std::time::Duration::from_millis(120));
        });

        Ok(())
    }

    pub fn launch_export_pipeline(
        &self,
        app: AppHandle,
        settings: &EditorSettings,
        req: ExportGameRequest,
    ) -> Result<(), String> {
        self.stop(&app)?;
        let my_run_id = self.run_id.fetch_add(1, Ordering::SeqCst) + 1;
        self.cancelled.store(false, Ordering::SeqCst);

        if req.packages.is_empty() && !req.build_web && !req.build_android {
            return Err("최소 1개 이상의 배포 타겟을 선택해 주세요.".to_string());
        }

        let caps = inspect_sdk_capabilities(settings, req.sdk_path_override.as_deref());
        let sdk_root_str = caps
            .sdk_root
            .clone()
            .ok_or_else(|| caps.summary.clone())?;
        if !caps.can_distribute_desktop {
            return Err(caps.summary);
        }
        if req.build_web && !caps.has_web_support {
            return Err("웹(HTML5) 지원 파일(<SDK>/web/)이 설치되어 있지 않습니다. Ren'Py 런처에서 웹 지원을 먼저 다운로드해 주세요.".to_string());
        }

        let clean_project_root = clean_path_str(&req.project_root);
        if !clean_project_root.is_dir() {
            return Err(format!("프로젝트 폴더를 찾을 수 없습니다: {}", clean_project_root.display()));
        }
        if req.build_android {
            if !caps.has_android_support {
                return Err("Android(RAPT) 지원 파일(<SDK>/rapt/)이 설치되어 있지 않습니다. Ren'Py 런처에서 Android 지원을 먼저 설치해 주세요.".to_string());
            }
            if !clean_project_root.join("android.json").is_file() {
                return Err("프로젝트에 android.json 설정이 없습니다. Ren'Py 런처에서 Android 구성을 먼저 완료해 주세요.".to_string());
            }
        }

        let dest_path = clean_path_str(&req.destination_dir);
        fs::create_dir_all(&dest_path)
            .map_err(|e| format!("출력 폴더를 생성할 수 없습니다 ({}): {e}", dest_path.display()))?;

        let sdk_root = PathBuf::from(&sdk_root_str);
        let (exe_path, base_args) = resolve_sdk_cli_entry(&sdk_root)?;

        let proj_arg = clean_project_root.to_string_lossy().to_string();
        let dest_arg = dest_path.to_string_lossy().to_string();

        let mut steps: Vec<(String, Vec<String>)> = Vec::new();
        if req.run_lint_first {
            steps.push((
                "Lint 문법 검사".into(),
                vec![proj_arg.clone(), "lint".into(), "--error-code".into()],
            ));
        }
        if req.run_add_from {
            steps.push(("call ... from 자동 부여".into(), vec![proj_arg.clone(), "add_from".into()]));
        }
        if !req.packages.is_empty() {
            let mut args = vec![
                "launcher".into(),
                "distribute".into(),
                proj_arg.clone(),
                "--destination".into(),
                dest_arg.clone(),
            ];
            for pkg in &req.packages {
                let p = pkg.trim();
                if !p.is_empty() {
                    args.push("--package".into());
                    args.push(p.to_string());
                }
            }
            if req.no_archive {
                args.push("--no-archive".into());
            }
            if req.no_update {
                args.push("--no-update".into());
            }
            steps.push((format!("데스크톱 배포판 빌드 ({})", req.packages.join(", ")), args));
        }
        if req.build_web {
            steps.push((
                "웹(HTML5) 빌드".into(),
                vec![
                    "launcher".into(),
                    "web_build".into(),
                    proj_arg.clone(),
                    "--destination".into(),
                    dest_arg.clone(),
                ],
            ));
        }
        if req.build_android {
            let mut args = vec![
                "launcher".into(),
                "android_build".into(),
                proj_arg.clone(),
                "--destination".into(),
                dest_arg.clone(),
            ];
            if req.android_bundle {
                args.push("--bundle".into());
            }
            steps.push((
                if req.android_bundle {
                    "Android AAB 번들 빌드".into()
                } else {
                    "Android APK 빌드".into()
                },
                args,
            ));
        }

        let slot = Arc::clone(&self.child);
        let run_id_ref = Arc::clone(&self.run_id);
        let cancelled = Arc::clone(&self.cancelled);

        thread::spawn(move || {
            let total = steps.len();
            let mut last_code: Option<i32> = Some(0);
            let mut success = true;
            let mut message = String::new();

            for (idx, (label, step_args)) in steps.into_iter().enumerate() {
                if run_id_ref.load(Ordering::SeqCst) != my_run_id {
                    return;
                }
                if cancelled.load(Ordering::SeqCst) {
                    success = false;
                    last_code = None;
                    message = "사용자가 내보내기 빌드를 중지했습니다.".into();
                    break;
                }
                let _ = app.emit(
                    "renpy-log",
                    LogEvent {
                        stream: "system".into(),
                        line: format!("[내보내기 {}/{}] {label} 시작…", idx + 1, total),
                    },
                );

                let mut cmd = Command::new(&exe_path);
                cmd.args(&base_args);
                cmd.args(&step_args);
                cmd.current_dir(&sdk_root);
                apply_no_window(&mut cmd);
                cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

                let mut child = match cmd.spawn() {
                    Ok(c) => c,
                    Err(e) => {
                        success = false;
                        last_code = None;
                        message = format!("{label} 실행 실패: {e}");
                        let _ = app.emit(
                            "renpy-log",
                            LogEvent {
                                stream: "stderr".into(),
                                line: message.clone(),
                            },
                        );
                        break;
                    }
                };

                spawn_pipe_forwarders(&app, &mut child);

                {
                    if let Ok(mut guard) = slot.lock() {
                        if run_id_ref.load(Ordering::SeqCst) != my_run_id {
                            let _ = child.kill();
                            let _ = child.wait();
                            return;
                        }
                        *guard = Some((my_run_id, child));
                    }
                }

                let code = loop {
                    if run_id_ref.load(Ordering::SeqCst) != my_run_id {
                        return;
                    }
                    let poll = {
                        let Ok(mut guard) = slot.lock() else {
                            break None;
                        };
                        match guard.as_mut() {
                            Some((id, c)) if *id == my_run_id => match c.try_wait() {
                                Ok(Some(status)) => {
                                    let _ = guard.take();
                                    Some(status.code())
                                }
                                Ok(None) => None,
                                Err(_) => {
                                    let _ = guard.take();
                                    Some(None)
                                }
                            },
                            _ => break None,
                        }
                    };
                    if let Some(c) = poll {
                        break c;
                    }
                    thread::sleep(std::time::Duration::from_millis(120));
                };

                if run_id_ref.load(Ordering::SeqCst) != my_run_id {
                    return;
                }
                last_code = code;
                if cancelled.load(Ordering::SeqCst) {
                    success = false;
                    message = "사용자가 내보내기 빌드를 중지했습니다.".into();
                    break;
                }
                if code != Some(0) {
                    success = false;
                    message = format!("{label} 실패 (종료 코드: {code:?})");
                    let _ = app.emit(
                        "renpy-log",
                        LogEvent {
                            stream: "stderr".into(),
                            line: format!("[내보내기] {message}"),
                        },
                    );
                    break;
                }
                let _ = app.emit(
                    "renpy-log",
                    LogEvent {
                        stream: "system".into(),
                        line: format!("[내보내기 {}/{}] {label} 완료", idx + 1, total),
                    },
                );
            }

            if run_id_ref.load(Ordering::SeqCst) != my_run_id {
                return;
            }
            let artifacts = list_dir_artifacts(&dest_path);
            if success {
                message = format!("내보내기 완료! 결과물 {}개 생성됨", artifacts.len());
                let _ = app.emit(
                    "renpy-log",
                    LogEvent {
                        stream: "system".into(),
                        line: format!("[내보내기] {message} — {}", dest_path.display()),
                    },
                );
            }

            let _ = app.emit("renpy-exit", ExitEvent { code: last_code });
            let _ = app.emit(
                "renpy-export-done",
                ExportDoneEvent {
                    success,
                    code: last_code,
                    destination_dir: dest_path.to_string_lossy().to_string(),
                    artifacts,
                    message,
                },
            );
        });

        Ok(())
    }
}

/// Optional SDK GUI image generator called after scaffolding a new project.
pub fn run_sdk_generate_gui(
    app: &AppHandle,
    settings: &EditorSettings,
    project_root: &Path,
    opts: &NewProjectOptions,
) -> Result<(), String> {
    let caps = inspect_sdk_capabilities(settings, None);
    let sdk_root = match caps.sdk_root {
        Some(r) if caps.can_distribute_desktop => PathBuf::from(r),
        _ => return Ok(()),
    };
    let (exe_path, base_args) = resolve_sdk_cli_entry(&sdk_root)?;
    let mut cmd = Command::new(&exe_path);
    cmd.args(&base_args);
    cmd.args([
        "launcher",
        "generate_gui",
        &project_root.to_string_lossy(),
        "--width",
        &opts.resolution_width.to_string(),
        "--height",
        &opts.resolution_height.to_string(),
        "--accent",
        opts.accent_color.trim(),
        "--replace-images",
        "--update-code",
    ]);
    if opts.theme_mode == "light" {
        cmd.arg("--light");
    }
    if opts.language == "korean" {
        cmd.args(["--language", "korean"]);
    } else if opts.language == "japanese" {
        cmd.args(["--language", "japanese"]);
    }
    cmd.current_dir(&sdk_root);
    apply_no_window(&mut cmd);
    let output = cmd
        .output()
        .map_err(|e| format!("generate_gui 실행 실패: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let _ = app.emit(
            "renpy-log",
            LogEvent {
                stream: "stderr".into(),
                line: format!("[새 프로젝트] SDK generate_gui 경고: {stderr}"),
            },
        );
    } else {
        let _ = app.emit(
            "renpy-log",
            LogEvent {
                stream: "system".into(),
                line: "[새 프로젝트] Ren'Py SDK GUI 이미지 생성 완료".into(),
            },
        );
    }
    Ok(())
}

/// Inspect the selected entry point without starting a game or changing settings.
#[tauri::command]
pub fn check_engine(settings: EditorSettings) -> Result<String, String> {
    let path = if settings.engine_mode == "sdk_exe" {
        if settings.sdk_exe_path.trim().is_empty() {
            return Err("Ren'Py SDK 실행 파일(renpy.exe) 경로를 지정하세요.".into());
        }
        let path = clean_path_str(&settings.sdk_exe_path);
        if path.is_dir() {
            path.join(if cfg!(windows) { "renpy.exe" } else { "renpy.sh" })
        } else {
            path
        }
    } else {
        if settings.rust_loader_dir.trim().is_empty() {
            return Err("로더 폴더를 지정하세요.".into());
        }
        if !settings.python_exe.trim().is_empty() && !clean_path_str(&settings.python_exe).is_file() {
            return Err("Python 실행 파일을 찾을 수 없습니다.".into());
        }
        clean_path_str(&settings.rust_loader_dir).join("renpy.py")
    };
    if !path.is_file() {
        return Err("엔진 파일을 찾을 수 없습니다. 경로를 확인하세요.".into());
    }
    Ok(format!("엔진 파일 확인됨 · {}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn test_inspect_sdk_capabilities_detects_desktop_web_android() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let sdk = std::env::temp_dir().join(format!("renpy_fake_sdk_{nanos}"));
        fs::create_dir_all(sdk.join("launcher")).unwrap();
        fs::create_dir_all(sdk.join("lib")).unwrap();
        fs::write(sdk.join("renpy.py"), "# dummy").unwrap();
        #[cfg(windows)]
        fs::write(sdk.join("renpy.exe"), b"").unwrap();
        #[cfg(not(windows))]
        fs::write(sdk.join("renpy.sh"), "#!/bin/sh\n").unwrap();

        let settings = EditorSettings {
            sdk_exe_path: sdk.to_string_lossy().to_string(),
            ..Default::default()
        };

        let caps = inspect_sdk_capabilities(&settings, None);
        assert!(caps.can_distribute_desktop);
        assert!(!caps.has_web_support);
        assert!(!caps.has_android_support);

        fs::create_dir_all(sdk.join("web")).unwrap();
        fs::create_dir_all(sdk.join("rapt")).unwrap();
        let caps2 = inspect_sdk_capabilities(&settings, None);
        assert!(caps2.can_distribute_desktop);
        assert!(caps2.has_web_support);
        assert!(caps2.has_android_support);

        let _ = fs::remove_dir_all(&sdk);
    }
}
