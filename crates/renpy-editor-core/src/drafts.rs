//! Project-local editor documents, separate from game output.
use crate::resolve_game_dir;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

fn allowed(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
fn directory(root: &Path, group: &str, create: bool) -> Result<PathBuf, String> {
    if !matches!(group, "designs" | "asset-edits" | "recovery") {
        return Err("잘못된 작업 폴더".into());
    }
    let mut dir = resolve_game_dir(root)?
        .0
        .canonicalize()
        .map_err(|e| e.to_string())?;
    for part in [".renpy-studio", group] {
        dir.push(part);
        if create && !dir.exists() {
            fs::create_dir(&dir).map_err(|e| e.to_string())?;
        }
        if let Ok(m) = dir.symlink_metadata() {
            if !m.is_dir() || m.is_symlink() || dir.canonicalize().ok().as_ref() != Some(&dir) {
                return Err("프로젝트 외부 폴더를 사용할 수 없습니다.".into());
            }
        }
    }
    Ok(dir)
}
pub fn list_drafts(root: &Path, group: &str) -> Result<Vec<String>, String> {
    let dir = directory(root, group, false)?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut list = Vec::new();
    for item in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        let p = item.path();
        if item.file_type().map_err(|e| e.to_string())?.is_file()
            && p.extension().is_some_and(|e| e == "json")
            && p.file_stem().and_then(|s| s.to_str()).is_some_and(allowed)
        {
            list.push(fs::read_to_string(p).map_err(|e| e.to_string())?);
        }
    }
    Ok(list)
}
pub fn write_draft(root: &Path, group: &str, id: &str, body: Option<&str>) -> Result<(), String> {
    if !allowed(id) {
        return Err("잘못된 작업 ID".into());
    }
    let dir = directory(root, group, body.is_some())?;
    let target = dir.join(format!("{id}.json"));
    if target.is_symlink() {
        return Err("링크 파일은 사용할 수 없습니다.".into());
    }
    let Some(text) = body else {
        return match fs::remove_file(target) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        };
    };
    let data: serde_json::Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    if data["id"] != id || data["version"] != 1 {
        return Err("작업 파일 형식 오류".into());
    }
    let temp = dir.join(format!(
        ".{id}-{}.tmp",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    let mut out = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|e| e.to_string())?;
    let result = out.write_all(text.as_bytes()).and_then(|_| out.sync_all());
    drop(out);
    result.and_then(|_| fs::rename(&temp, target)).map_err(|e| {
        let _ = fs::remove_file(temp);
        e.to_string()
    })
}
#[test]
fn project_round_trip() {
    let dir = std::env::temp_dir().join(format!("studio-draft-{}", std::process::id()));
    fs::create_dir_all(dir.join("game")).unwrap();
    fs::write(dir.join("game/script.rpy"), "label start:\n    return").unwrap();
    let body = r#"{"version":1,"id":"abc","name":"여름"}"#;
    for group in ["designs", "asset-edits", "recovery"] {
        assert!(write_draft(&dir, group, "../x", Some(body)).is_err());
        write_draft(&dir, group, "abc", Some(body)).unwrap();
        write_draft(&dir, group, "abc", Some(body)).unwrap();
        assert_eq!(list_drafts(&dir, group).unwrap(), vec![body]);
    }
    assert!(write_draft(&dir, "game", "abc", Some(body)).is_err());
    let (_, _, buf) = crate::export_project_zip_to_bytes(&dir, false).unwrap();
    let imported = crate::import_project_zip_bytes(&dir.join("library"), "test.zip", &buf).unwrap();
    for group in ["designs", "asset-edits"] {
        assert_eq!(
            list_drafts(Path::new(&imported.root_path), group).unwrap(),
            vec![body]
        );
    }
    let zip = zip::ZipArchive::new(std::io::Cursor::new(buf)).unwrap();
    assert!(zip.file_names().any(|n| n.ends_with("designs/abc.json")));
    assert!(zip.file_names().all(|n| !n.contains("recovery/")));
    write_draft(&dir, "designs", "abc", None).unwrap();
    assert!(list_drafts(&dir, "designs").unwrap().is_empty());
    fs::remove_dir_all(dir).unwrap();
}
