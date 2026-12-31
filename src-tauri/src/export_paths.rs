//! 웹 빌드 출력 경로 결정. Ren'Py `web_build`는 시작할 때 `--destination` 폴더를
//! `shutil.rmtree`로 통째로 지우므로, 사용자가 고른 폴더를 그대로 넘기면 안 됩니다.
#![cfg_attr(target_os = "android", allow(dead_code))]

use std::fs;
use std::path::{Path, PathBuf};

use renpy_editor_core::strip_windows_verbatim_prefix;

/// Canonicalizes the deepest existing ancestor and re-appends the missing tail.
fn resolve_existing(path: &Path) -> PathBuf {
    let mut tail = Vec::new();
    let mut cur = path;
    loop {
        if let Ok(real) = cur.canonicalize() {
            let mut out = strip_windows_verbatim_prefix(&real);
            out.extend(tail.iter().rev());
            return out;
        }
        match (cur.parent(), cur.file_name()) {
            (Some(parent), Some(name)) => {
                tail.push(name.to_os_string());
                cur = parent;
            }
            _ => return path.to_path_buf(),
        }
    }
}

fn web_folder_name(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.trim_matches([' ', '.']);
    format!("{}-web", if cleaned.is_empty() { "game" } else { cleaned })
}

/// 이전 웹 빌드 결과물로 보이는지 확인합니다. `.git`이 있으면 배포용 저장소일 수 있어 지우지 않습니다.
fn looks_like_web_build(dir: &Path) -> bool {
    dir.join("index.html").is_file()
        && ["game.zip", "renpy.wasm", "renpy-pre.js"]
            .iter()
            .any(|marker| dir.join(marker).is_file())
        && fs::symlink_metadata(dir.join(".git")).is_err()
}

/// Picks the dedicated folder handed to `web_build`, refusing anything whose deletion could lose data.
/// The web zip is written next to it as `<folder>.zip`, i.e. inside `dest_dir`.
pub fn web_build_dir(
    dest_dir: &Path,
    build_name: &str,
    project_root: &Path,
    sdk_root: &Path,
) -> Result<PathBuf, String> {
    let web_dir = dest_dir.join(web_folder_name(build_name));
    let resolved = resolve_existing(&web_dir);
    for (label, protected) in [("프로젝트", project_root), ("Ren'Py SDK", sdk_root)] {
        if resolve_existing(protected).starts_with(&resolved) {
            return Err(format!(
                "웹 빌드 폴더가 {label} 폴더와 같거나 그 상위 폴더라서 빌드할 수 없습니다. 다른 출력 폴더를 선택해 주세요: {}",
                web_dir.display()
            ));
        }
    }
    let Ok(meta) = fs::symlink_metadata(&web_dir) else {
        return Ok(web_dir);
    };
    if !meta.is_dir() {
        return Err(format!(
            "웹 빌드 폴더 위치에 같은 이름의 파일이나 링크가 있습니다. 옮기거나 다른 출력 폴더를 선택해 주세요: {}",
            web_dir.display()
        ));
    }
    let is_empty = fs::read_dir(&web_dir)
        .map_err(|e| format!("웹 빌드 폴더를 확인할 수 없습니다 ({}): {e}", web_dir.display()))?
        .next()
        .is_none();
    if !is_empty && !looks_like_web_build(&web_dir) {
        return Err(format!(
            "웹 빌드는 이 폴더의 내용을 모두 지우고 새로 만듭니다. 이전 웹 빌드 결과물로 보이지 않는 파일이 있어 중단했습니다. 폴더를 옮기거나 지운 뒤 다시 시도해 주세요: {}",
            web_dir.display()
        ));
    }
    Ok(web_dir)
}

/// Removes what a stopped or failed web build left in the folder `web_build_dir` returned. `web_build`
/// writes `index.html` near the end, so without it the next build would refuse the folder.
/// A folder that still passes as a previous build is kept.
pub fn discard_partial_web_build(web_dir: &Path) {
    let is_real_dir = fs::symlink_metadata(web_dir).is_ok_and(|m| m.is_dir());
    if is_real_dir && !web_dir.join("index.html").exists() && !web_dir.join(".git").exists() {
        let _ = fs::remove_dir_all(web_dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::temp_dir;

    #[test]
    fn uses_dedicated_subfolder_and_never_the_chosen_folder() {
        let tmp = temp_dir("web_sub");
        let (project, sdk, out) = (tmp.join("proj"), tmp.join("sdk"), tmp.join("out"));
        for d in [&project, &sdk, &out] {
            fs::create_dir_all(d).unwrap();
        }
        fs::write(out.join("desktop.zip"), b"x").unwrap();
        assert_eq!(web_build_dir(&out, "my_game", &project, &sdk).unwrap(), out.join("my_game-web"));
        assert_eq!(web_build_dir(&out, "../a:b", &project, &sdk).unwrap(), out.join("_a_b-web"));
        assert_eq!(web_build_dir(&out, "  ", &project, &sdk).unwrap(), out.join("game-web"));
        // 상위 폴더를 출력 위치로 골라도 하위 폴더만 사용하므로 안전합니다.
        assert_eq!(web_build_dir(&tmp, "my_game", &project, &sdk).unwrap(), tmp.join("my_game-web"));
        // 아직 없는 출력 폴더도 허용합니다.
        assert!(web_build_dir(&tmp.join("new").join("dir"), "g", &project, &sdk).is_ok());
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn refuses_non_empty_folder_unless_previous_web_build() {
        let tmp = temp_dir("web_prev");
        let (project, sdk) = (tmp.join("proj"), tmp.join("sdk"));
        let web = tmp.join("g-web");
        for d in [&project, &sdk, &web] {
            fs::create_dir_all(d).unwrap();
        }
        let run = || web_build_dir(&tmp, "g", &project, &sdk);
        assert!(run().is_ok(), "empty folder");
        fs::write(web.join("index.html"), b"").unwrap();
        assert!(run().is_err(), "unrelated site");
        fs::write(web.join("game.zip"), b"").unwrap();
        assert!(run().is_ok(), "previous build");
        fs::create_dir(web.join(".git")).unwrap();
        assert!(run().is_err(), "published repository");
        fs::remove_dir_all(&web).unwrap();
        fs::write(&web, b"file").unwrap();
        assert!(run().is_err(), "plain file");
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn partial_web_build_is_discarded_so_a_retry_works() {
        let tmp = temp_dir("web_partial");
        let other = tmp.join("other");
        let web = tmp.join("g-web");
        fs::create_dir_all(&other).unwrap();
        fs::create_dir_all(&web).unwrap();
        let run = || web_build_dir(&tmp, "g", &other, &other);
        fs::write(web.join("game.zip"), b"").unwrap();
        assert!(run().is_err());
        discard_partial_web_build(&web);
        assert!(!web.exists());
        assert!(run().is_ok());
        discard_partial_web_build(&web);

        // 빌드가 폴더를 비우기 전에 중지되면 이전 결과물은 그대로 둡니다.
        fs::create_dir_all(&web).unwrap();
        fs::write(web.join("index.html"), b"").unwrap();
        fs::write(web.join("game.zip"), b"").unwrap();
        discard_partial_web_build(&web);
        assert!(web.join("game.zip").is_file());
        assert!(run().is_ok());
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn refuses_folder_that_is_or_contains_project_or_sdk() {
        let tmp = temp_dir("web_protect");
        let web = tmp.join("g-web");
        let inner = web.join("nested").join("proj");
        let other = tmp.join("other");
        fs::create_dir_all(&inner).unwrap();
        fs::create_dir_all(&other).unwrap();
        // 이전 웹 빌드처럼 보여도 프로젝트나 SDK를 포함하면 거부합니다.
        fs::write(web.join("index.html"), b"").unwrap();
        fs::write(web.join("game.zip"), b"").unwrap();
        assert!(web_build_dir(&tmp, "g", &web, &other).is_err());
        assert!(web_build_dir(&tmp, "g", &inner, &other).is_err());
        assert!(web_build_dir(&tmp, "g", &other, &inner).is_err());
        assert!(web_build_dir(&tmp, "g", &other, &other).is_ok());
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_web_folder() {
        let tmp = temp_dir("web_link");
        let real = tmp.join("real");
        let other = tmp.join("other");
        fs::create_dir_all(&real).unwrap();
        fs::create_dir_all(&other).unwrap();
        std::os::unix::fs::symlink(&real, tmp.join("g-web")).unwrap();
        assert!(web_build_dir(&tmp, "g", &other, &other).is_err());
        assert!(web_build_dir(&tmp, "g", &real, &other).is_err());
        fs::remove_dir_all(&tmp).unwrap();
    }
}
