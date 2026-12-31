//! tauri.conf.json의 리소스 glob은 제외 패턴을 지원하지 않아 허용할 확장자를 나열합니다.
//! 샘플에 새 형식의 파일을 추가하면 이 테스트가 누락을 알려 줍니다.

use std::path::Path;

fn patterns() -> Vec<String> {
    let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    conf["bundle"]["resources"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().strip_prefix("../sample-project/").unwrap().to_string())
        .collect()
}

fn bundled(patterns: &[String], rel: &str) -> bool {
    patterns.iter().any(|p| match p.strip_prefix("**/*") {
        Some(suffix) => rel.ends_with(suffix),
        None => p == rel,
    })
}

#[test]
fn bundle_covers_sample_sources() {
    let patterns = patterns();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../sample-project");
    let mut seen = 0;
    for entry in walkdir::WalkDir::new(&root).into_iter().filter_map(|e| e.ok()) {
        if !entry.file_type().is_file() {
            continue;
        }
        let rel = entry.path().strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
        // 로컬에서 실행하거나 편집할 때 생기는 파일은 검사하지 않습니다.
        let generated = rel.starts_with("game/saves/")
            || rel.starts_with("game/cache/")
            || rel.split('/').any(|s| s.starts_with('.'))
            || [".rpyc", ".rpymc", ".rpyb", ".bak", ".txt", ".log"].iter().any(|e| rel.ends_with(e));
        if !generated {
            seen += 1;
            assert!(bundled(&patterns, &rel), "tauri.conf.json resources에 없는 샘플 파일: {rel}");
        }
    }
    assert!(seen > 0);
}

#[test]
fn bundle_skips_local_run_leftovers() {
    let patterns = patterns();
    for rel in [
        "game/saves/persistent",
        "game/saves/1-1-LT1.save",
        "game/cache/bytecode-312.rpyb",
        "game/script.rpyc",
        "game/lib.rpymc",
        "game/script.rpy.bak",
        "log.txt",
    ] {
        assert!(!bundled(&patterns, rel), "{rel}");
    }
}
