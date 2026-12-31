/** 저장하지 않은 스크립트 버퍼의 복구본 저장소 (localStorage, 프로젝트 루트별). */

export interface ScriptRecord {
  id: string;
  path: string;
  content: string;
  /** 편집을 시작한 시점의 디스크 해시 */
  baseHash: string | null;
  hasBom: boolean;
  lineEnding: "lf" | "crlf";
  cursorLine: number;
  time: number;
  /** 이번 세션이 계속 갱신하는 복구본. 이전 세션에서 남은 것은 false로 바꿔 덮어쓰지 않는다. */
  live: boolean;
}

export type ScriptSnapshot = Omit<ScriptRecord, "id" | "time" | "live">;

const PREFIX = "studio:script-recovery:";

function isRecord(value: unknown): value is ScriptRecord {
  const r = value as ScriptRecord | null;
  return Boolean(
    r &&
      typeof r === "object" &&
      typeof r.id === "string" &&
      typeof r.path === "string" &&
      r.path &&
      typeof r.content === "string" &&
      Number.isFinite(r.time),
  );
}

export function readScriptRecords(root: string): ScriptRecord[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PREFIX + root) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isRecord) : [];
  } catch {
    return [];
  }
}

function writeScriptRecords(root: string, records: ScriptRecord[]): boolean {
  try {
    if (records.length === 0) localStorage.removeItem(PREFIX + root);
    else localStorage.setItem(PREFIX + root, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function saveLiveScriptRecord(root: string, snapshot: ScriptSnapshot): boolean {
  const records = readScriptRecords(root);
  const prev = records.find((r) => r.live && r.path === snapshot.path);
  const next: ScriptRecord = {
    ...snapshot,
    id: prev?.id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    time: Date.now(),
    live: true,
  };
  return writeScriptRecords(root, [next, ...records.filter((r) => r !== prev)]);
}

export function clearLiveScriptRecord(root: string, path: string): void {
  const records = readScriptRecords(root);
  const next = records.filter((r) => !(r.live && r.path === path));
  if (next.length !== records.length) writeScriptRecords(root, next);
}

export function removeScriptRecord(root: string, id: string): void {
  writeScriptRecords(
    root,
    readScriptRecords(root).filter((r) => r.id !== id),
  );
}

export function clearScriptRecords(root: string): void {
  writeScriptRecords(root, []);
}

/** 프로젝트를 열 때 이전 세션의 복구본을 고정하고 최신순으로 돌려준다. */
export function adoptScriptRecords(root: string): ScriptRecord[] {
  const records = readScriptRecords(root);
  if (records.some((r) => r.live)) {
    writeScriptRecords(
      root,
      records.map((r) => ({ ...r, live: false })),
    );
  }
  return records.map((r) => ({ ...r, live: false })).sort((a, b) => b.time - a.time);
}
