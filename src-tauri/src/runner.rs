use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;

use renpy_editor_core::strip_windows_verbatim_prefix;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

fn clean_path_str(raw: &str) -> PathBuf {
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
    /// Path to standard Ren'Py SDK executable (renpy.exe / renpy.sh)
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

#[derive(Default)]
pub struct RenpyRunner {
    child: Arc<Mutex<Option<Child>>>,
}

impl RenpyRunner {
    pub fn stop(&self, app: &AppHandle) -> Result<(), String> {
        let mut guard = self.child.lock().map_err(|_| "실행기 락 획득 실패")?;
        if let Some(mut child) = guard.take() {
            let pid = child.id();
            #[cfg(windows)]
            {
                let _ = Command::new("taskkill")
                    .args(["/PID", &pid.to_string(), "/T", "/F"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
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

        let clean_project_root = clean_path_str(project_root);

        let mut cmd = if settings.engine_mode == "sdk_exe" && !settings.sdk_exe_path.trim().is_empty()
        {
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

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Ren'Py 실행에 실패했습니다: {e}"))?;

        if let Some(stdout) = child.stdout.take() {
            let app_out = app.clone();
            thread::spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines().map_while(Result::ok) {
                    let _ = app_out.emit(
                        "renpy-log",
                        LogEvent {
                            stream: "stdout".into(),
                            line,
                        },
                    );
                }
            });
        }
        if let Some(stderr) = child.stderr.take() {
            let app_err = app.clone();
            thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().map_while(Result::ok) {
                    let _ = app_err.emit(
                        "renpy-log",
                        LogEvent {
                            stream: "stderr".into(),
                            line,
                        },
                    );
                }
            });
        }

        let slot = Arc::clone(&self.child);
        {
            let mut guard = slot.lock().map_err(|_| "실행기 락 획득 실패")?;
            *guard = Some(child);
        }

        thread::spawn(move || loop {
            let done_code = {
                let Ok(mut guard) = slot.lock() else {
                    break;
                };
                match guard.as_mut() {
                    Some(c) => match c.try_wait() {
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
                    None => break,
                }
            };
            if let Some(code) = done_code {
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
