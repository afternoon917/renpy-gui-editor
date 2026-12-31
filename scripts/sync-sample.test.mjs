import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";

const script = path.resolve("scripts/sync-sample.mjs");
let tmp = "";

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

it("샘플을 로컬에서 실행해 생긴 로그와 세이브는 복사하지 않는다", () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sync-sample-"));
  const kept = ["project.json", "game/script.rpy", "game/log.txt"];
  const leftovers = [
    "log.txt",
    "traceback.txt",
    "errors.txt",
    "game/script.rpyc",
    "game/saves/persistent",
  ];
  for (const rel of [...kept, ...leftovers]) {
    const file = path.join(tmp, "sample-project", rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "x");
  }
  execFileSync(process.execPath, [script], { cwd: tmp });
  const out = path.join(tmp, "public", "sample-project");
  expect(kept.filter((rel) => !fs.existsSync(path.join(out, rel)))).toEqual([]);
  expect(leftovers.filter((rel) => fs.existsSync(path.join(out, rel)))).toEqual([]);
});
