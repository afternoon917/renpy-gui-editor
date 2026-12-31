use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use renpy_editor_core::write_text_atomic;

use crate::runner::EditorSettings;

fn backup_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".bak");
    PathBuf::from(name)
}

/// Loads settings. A corrupt file is kept as `settings.json.bak` before the next save replaces it.
pub fn load_settings(path: &Path) -> EditorSettings {
    let parsed = match fs::read(path) {
        Ok(bytes) => {
            let body = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
            serde_json::from_slice::<EditorSettings>(body).map_err(|e| e.to_string())
        }
        Err(e) if e.kind() == ErrorKind::NotFound => return EditorSettings::default(),
        Err(e) => Err(e.to_string()),
    };
    parsed.unwrap_or_else(|e| {
        eprintln!("설정 파일을 읽을 수 없어 기본값을 사용합니다 ({}): {e}", path.display());
        if let Err(e) = fs::copy(path, backup_path(path)) {
            eprintln!("손상된 설정 파일 백업 실패: {e}");
        }
        EditorSettings::default()
    })
}

pub fn store_settings(path: &Path, settings: &EditorSettings) -> Result<(), String> {
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("설정 직렬화 실패: {e}"))?;
    write_text_atomic(path, &json).map_err(|e| format!("설정 저장 실패: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::temp_dir;

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let tmp = temp_dir("settings_partial");
        let path = tmp.join("settings.json");
        fs::write(&path, r#"{"sdk_exe_path":"/opt/sdk","rust_accel_enabled":false}"#).unwrap();
        let s = load_settings(&path);
        assert_eq!(s.sdk_exe_path, "/opt/sdk");
        assert!(!s.rust_accel_enabled);
        assert!(s.rpyc_prefetch_enabled);
        assert_eq!(s.engine_mode, "rust_loader");
        assert!(!backup_path(&path).exists());
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn corrupt_file_is_backed_up_and_survives_save() {
        let tmp = temp_dir("settings_corrupt");
        let path = tmp.join("settings.json");
        fs::write(&path, b"{\"sdk_exe_path\": \"/opt/sd").unwrap();
        let s = load_settings(&path);
        assert_eq!(s.sdk_exe_path, "");
        store_settings(&path, &s).unwrap();
        assert_eq!(fs::read(backup_path(&path)).unwrap(), b"{\"sdk_exe_path\": \"/opt/sd");
        assert_eq!(load_settings(&path).engine_mode, "rust_loader");
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn save_errors_are_reported() {
        let tmp = temp_dir("settings_err");
        let file = tmp.join("not_a_dir");
        fs::write(&file, b"x").unwrap();
        assert!(store_settings(&file.join("settings.json"), &EditorSettings::default()).is_err());
        fs::remove_dir_all(&tmp).unwrap();
    }
}
