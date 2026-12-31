import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const src = path.join(root, "sample-project");
const dst = path.join(root, "public", "sample-project");

// 샘플을 로컬에서 실행하면 생기는 세이브·캐시·컴파일 결과·로그·백업은 배포물에 넣지 않습니다.
// (데스크톱 번들 리소스는 src-tauri/tauri.conf.json의 확장자 목록으로 제한합니다.)
function isLocalLeftover(full) {
  const rel = path.relative(src, full).replace(/\\/g, "/").toLowerCase();
  return (
    rel === "game/saves" ||
    rel === "game/cache" ||
    path.basename(rel).startsWith(".") ||
    /^(log|traceback|errors)\.txt$/.test(rel) ||
    /\.(rpyc|rpymc|rpyb|bak|log)$/.test(rel)
  );
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const srcPath = path.join(from, entry.name);
    if (isLocalLeftover(srcPath)) continue;
    const dstPath = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

if (fs.existsSync(dst)) {
  fs.rmSync(dst, { recursive: true, force: true });
}

if (fs.existsSync(src)) {
  copyDir(src, dst);
  const gameDir = path.join(src, "game");
  const scripts = [];
  const images = [];
  const audio = [];

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (isLocalLeftover(full)) continue;
      const rel = path.relative(gameDir, full).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const lower = entry.name.toLowerCase();
        if (lower.endsWith(".rpy")) scripts.push(rel);
        else if (/\.(png|jpg|jpeg|webp|avif|svg)$/.test(lower)) images.push(rel);
        else if (/\.(wav|ogg|mp3|opus|flac)$/.test(lower)) audio.push(rel);
      }
    }
  }

  walk(gameDir);
  scripts.sort((a, b) => {
    const aIsTl = a.startsWith("tl/") ? 1 : 0;
    const bIsTl = b.startsWith("tl/") ? 1 : 0;
    if (aIsTl !== bIsTl) return aIsTl - bIsTl;
    return a.localeCompare(b);
  });
  images.sort((a, b) => {
    const aIsGui = a.startsWith("gui/") ? 1 : 0;
    const bIsGui = b.startsWith("gui/") ? 1 : 0;
    if (aIsGui !== bIsGui) return aIsGui - bIsGui;
    return a.localeCompare(b);
  });
  audio.sort();
  fs.writeFileSync(
    path.join(dst, "manifest.json"),
    JSON.stringify({ name: "The Question (Ren'Py 공식 예제)", scripts, images, audio }, null, 2),
    "utf8",
  );
  console.log(`Synced sample-project (${scripts.length} scripts, ${images.length} images, ${audio.length} audio)`);
}
