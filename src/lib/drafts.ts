import { effects } from "./imageEdit";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { GuiThemeSpec } from "./types";
import type { ImageEdit } from "./imageEdit";
import type { AudioEditSpec } from "./assetEdit";
import { parseThemePackJson, pickSourceDefines } from "./guiDesign";

export type MediaKind = "image" | "audio";
export type DraftData =
  | { kind: "gui"; spec: GuiThemeSpec; css: string }
  | { kind: MediaKind; path: string; fingerprint?: string; settings?: ImageEdit | AudioEditSpec };
export type Draft = { id: string; name: string; version: 1; updated: number; data: DraftData };
export type Group = "designs" | "asset-edits" | "recovery";
export const groupOf = (d: Draft) => (d.data.kind === "gui" ? "designs" : "asset-edits");
export function newDraft(name: string, data: DraftData): Draft {
  return { id: crypto.randomUUID(), version: 1, updated: Date.now(), name, data };
}
export function parseDraft(raw: string): Draft {
  const doc = JSON.parse(raw) as Draft;
  if (
    typeof doc.id !== "string" ||
    doc.version !== 1 ||
    !/^[a-z0-9-]{1,80}$/i.test(doc.id) ||
    typeof doc.name !== "string" ||
    !Number.isFinite(doc.updated)
  )
    throw Error("지원하지 않는 작업본");
  const data = doc.data;
  if (data.kind === "gui") {
    const checked = parseThemePackJson(JSON.stringify(data));
    if (
      !data.spec?.namebox?.background ||
      !data.spec?.textbox?.background ||
      !data.spec?.frame ||
      !data.spec?.notify ||
      !data.spec?.slotOverrides ||
      !checked ||
      !data.spec.typography ||
      !data.spec.overlays ||
      !data.spec.choice ||
      !data.spec.quickMenu ||
      typeof data.css !== "string"
    )
      throw Error("시안 형식 오류");
    const sourceDefines = pickSourceDefines(data.spec.sourceDefines);
    data.spec = checked.spec;
    if (sourceDefines) data.spec.sourceDefines = sourceDefines;
  } else if (
    !["image", "audio"].includes(data.kind) ||
    typeof data.path !== "string" ||
    !data.path ||
    data.path.split(/[\\/]/).includes("..")
  )
    throw Error("에셋 경로 오류");
  if (
    data.kind === "image" &&
    data.settings &&
    (!("stack" in data.settings) ||
      !Array.isArray(data.settings.stack) ||
      data.settings.stack.some((effect) => !Object.hasOwn(effects, effect.kind)))
  )
    throw Error("지원하지 않는 이미지 보정");
  if (data.kind === "audio" && data.settings && !("role" in data.settings)) throw Error("잘못된 오디오 보정");
  return doc;
}
async function browserStore<T>(root: string, group: Group, id: string | null, body?: string | null) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("studio-project-drafts", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("documents");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("documents", id ? "readwrite" : "readonly");
      const store = tx.objectStore("documents");
      const key = [root, group, id ?? ""];
      const req = !id
        ? store.getAll(IDBKeyRange.bound(key, [root, group, "\uffff"]))
        : body == null
          ? store.delete(key)
          : store.put(body, key);
      tx.oncomplete = () => resolve(req.result as T);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export function listDrafts(projectRoot: string, group: Group) {
  return isTauri()
    ? invoke<string[]>("list_drafts", { projectRoot, group })
    : browserStore<string[]>(projectRoot, group, null);
}
let pending = Promise.resolve();
export function writeDraft(projectRoot: string, group: Group, id: string, doc: Draft | null) {
  const body = doc ? JSON.stringify(doc) : null;
  const next = pending.then(() =>
    isTauri()
      ? invoke<void>("write_draft", { projectRoot, group, id, body })
      : browserStore<void>(projectRoot, group, id, body),
  );
  pending = next.catch(() => {});
  return next;
}
export const flushWrites = () => pending;
