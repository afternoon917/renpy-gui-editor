use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

/// Fresh canonical temp folder; callers remove it when done.
pub fn temp_dir(tag: &str) -> PathBuf {
    static SEQ: AtomicU32 = AtomicU32::new(0);
    let seq = SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("renpy_studio_{tag}_{}_{nanos}_{seq}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    renpy_editor_core::strip_windows_verbatim_prefix(&dir.canonicalize().unwrap())
}
