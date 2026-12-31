import { create } from "zustand";
import { useEditorStore as editor } from "./editorStore";
import {
  newDraft,
  writeDraft,
  groupOf,
  parseDraft,
  listDrafts,
  flushWrites,
  type Draft,
  type DraftData,
  type MediaKind,
} from "../lib/drafts";
import { confirmAction, confirmUnsaved } from "../lib/confirmDialog";
import { getGuiPreset, parseGuiCss, scaleGuiSpec, serializeGuiCss } from "../lib/guiDesign";
import { type ExternalGuiMerge, mergeExternalGuiEdits } from "../lib/guiExternalEdits";
import type { GuiThemeSpec } from "../lib/types";

export interface MediaHistoryBridge {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

interface Workbench {
  root: string;
  docs: Draft[];
  current: Draft | null;
  ready: boolean;
  dirty: boolean;
  editing: boolean;
  savedAt: number;
  error: string;
  applied: Record<string, string>;
  revision: string;
  busy: boolean;
  savedCopy: string;
  selection: string;
  rename: "new" | "duplicate" | "rename" | null;
  mediaHistory: MediaHistoryBridge | null;
}
const initial: Workbench = {
  root: "",
  docs: [],
  current: null,
  ready: false,
  dirty: false,
  editing: false,
  savedAt: 0,
  error: "",
  applied: {},
  revision: "",
  busy: false,
  savedCopy: "",
  selection: "대사창",
  rename: null,
  mediaHistory: null,
};
export const useBench = create<Workbench>(() => initial);
const { getState: get, setState: set } = useBench;
let timer: ReturnType<typeof setTimeout> | undefined;
let loadToken = 0;
/** '나중에'를 고른 복구본. 같은 세션에서 다시 묻지 않는다. */
const postponedRecovery = new Set<string>();
const remember = (root: string, id: string) => {
  try {
    localStorage.setItem("studio:last:" + root, id);
  } catch {
    /* optional */
  }
};
function fail(e: unknown) {
  set({ error: String(e) });
}
export function setMediaHistory(bridge: MediaHistoryBridge | null) {
  set({ mediaHistory: bridge });
}
export function cancelRecoveryTimer() {
  clearTimeout(timer);
}
export function resumeRecoveryTimer() {
  if (get().dirty) schedule();
}
export async function clearCurrentRecovery() {
  const { root, current } = get();
  clearTimeout(timer);
  set({ dirty: false });
  if (!root || !current) return;
  try {
    await writeDraft(root, "recovery", current.id, null);
  } catch {
    // best-effort when abandoning deleted project
  }
}
function install(d: Draft, saved: boolean, editing = false) {
  clearTimeout(timer);
  if (d.data.kind === "gui") {
    const { spec, css } = d.data;
    editor.setState({
      activeGuiDesign: spec,
      activeGuiCss: css,
      guiCssDiagnostics: parseGuiCss(css, spec).diagnostics,
      guiPast: [],
      guiFuture: [],
      guiDesignDirty: false,
    });
  }
  set({
    current: d,
    dirty: !saved,
    editing,
    revision: saved ? d.id + "-" + d.updated : "",
    savedAt: saved && (d.data.kind === "gui" || d.data.settings) ? d.updated : 0,
    savedCopy: "",
    selection: "대사창",
    rename: null,
    mediaHistory: null,
  });
  remember(get().root, d.id);
  if (!saved) schedule();
}
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    void recover();
  }, 3000);
}
export async function recover() {
  const { current, dirty, busy, root } = get();
  if (!current || !dirty || !root) return true;
  if (busy) {
    schedule();
    return true;
  }
  try {
    await writeDraft(root, "recovery", current.id, current);
    return true;
  } catch (e) {
    fail(e);
    return false;
  }
}
export function updateDraft(data: DraftData, isDefault = false) {
  const { current, docs } = get();
  if (!current || current.data.kind !== data.kind) return;
  const saved = docs.find((d) => d.id === current.id);
  const cleanSaved =
    saved &&
    (data.kind === "gui" && saved.data.kind === "gui"
      ? saved.data.css === data.css &&
        (saved.data.spec === data.spec || JSON.stringify(saved.data.spec) === JSON.stringify(data.spec))
      : JSON.stringify(saved.data) === JSON.stringify(data));
  const clean = Boolean(cleanSaved || (!saved && data.kind !== "gui" && isDefault));
  set({
    current: cleanSaved
      ? saved
      : {
          ...current,
          name: data.kind === "gui" ? current.name : data.path.split("/").pop()!,
          data,
          updated: Math.max(Date.now(), current.updated + 1),
        },
    revision: cleanSaved ? saved!.id + "-" + saved!.updated : "",
    dirty: !clean,
    savedCopy: "",
  });
  if (clean) {
    clearTimeout(timer);
    if (get().root) {
      void writeDraft(get().root, "recovery", current.id, null).catch(fail);
    }
  } else schedule();
}
export function syncGui() {
  const { activeGuiDesign: spec, activeGuiCss: css } = editor.getState();
  if (spec && get().ready && get().current?.data.kind === "gui") updateDraft({ kind: "gui", spec, css });
}
/** external이 있으면 모든 GUI 시안에 합치고, 설치한 시안의 병합 결과를 돌려준다. */
export async function initBench(
  root: string,
  spec: GuiThemeSpec,
  applied: Record<string, string> = {},
  external?: { guiRpy: string; lastApplied: Record<string, string> },
): Promise<ExternalGuiMerge | undefined> {
  const token = ++loadToken;
  clearTimeout(timer);
  set({ ...initial, root, applied });
  try {
    await flushWrites();
    if (token !== loadToken || editor.getState().projectIndex?.root_path !== root) return;
    const rows = await Promise.all(
      (["designs", "asset-edits", "recovery"] as const).map((g) => listDrafts(root, g)),
    );
    if (token !== loadToken || editor.getState().projectIndex?.root_path !== root) return;
    const docs: Draft[] = [];
    let invalid = 0;
    for (const [i, group] of rows.entries())
      for (const raw of group) {
        if (token !== loadToken || editor.getState().projectIndex?.root_path !== root) return;
        try {
          const d = parseDraft(raw);
          if (i === 2) {
            const old = docs.find((x) => x.id === d.id);
            // 저장본이 더 최신이면 묻지 않고 복구본을 정리한다.
            let choice: "save" | "discard" | "cancel" = "discard";
            if (!old || old.updated < d.updated) {
              if (postponedRecovery.has(root + "\n" + d.id)) continue;
              choice = await confirmUnsaved({
                title: "작업 복구",
                message:
                  "저장하지 않은 ‘" +
                  d.name +
                  "’ 작업을 복구할까요?\n‘나중에’를 고르면 복구본을 보관하고 다음에 앱을 열 때 다시 묻습니다.",
                saveLabel: "복구",
                discardLabel: "버리기",
                cancelLabel: "나중에",
                wait: true,
              });
              if (token !== loadToken || editor.getState().projectIndex?.root_path !== root) return;
            }
            if (choice === "cancel") {
              postponedRecovery.add(root + "\n" + d.id);
              if (old || d.id === "base") {
                // 같은 id의 작업본을 다시 편집·저장할 때 보관한 복구본이 지워지지 않도록 옮긴다.
                const kept = { ...d, id: crypto.randomUUID() };
                postponedRecovery.add(root + "\n" + kept.id);
                await writeDraft(root, "recovery", kept.id, kept);
                await writeDraft(root, "recovery", d.id, null);
              }
              continue;
            }
            if (choice === "save") {
              const duplicate =
                d.data.kind === "gui" &&
                (old || docs.some((x) => x.data.kind === "gui" && x.name === d.name));
              let name = d.name;
              if (duplicate) {
                name += " (복구)";
                for (let n = 2; docs.some((x) => x.data.kind === "gui" && x.name === name); n++)
                  name = d.name + " (복구 " + n + ")";
              }
              const restored = {
                ...d,
                id: duplicate ? crypto.randomUUID() : d.id,
                name,
                updated: Math.max(Date.now(), d.updated),
              };
              await writeDraft(root, groupOf(restored), restored.id, restored);
              if (token !== loadToken || editor.getState().projectIndex?.root_path !== root) return;
              if (old && !duplicate) docs.splice(docs.indexOf(old), 1);
              docs.unshift(restored);
              remember(root, restored.id);
            }
            if (token !== loadToken || editor.getState().projectIndex?.root_path !== root) return;
            await writeDraft(root, "recovery", d.id, null);
          } else docs.push(d);
        } catch {
          invalid++;
        }
      }
    if (token !== loadToken || editor.getState().projectIndex?.root_path !== root) return;
    let last = "";
    try {
      last = localStorage.getItem("studio:last:" + root) ?? "";
    } catch {}

    const base = {
      ...newDraft("기본 화면", { kind: "gui", spec, css: serializeGuiCss(spec) }),
      id: "base",
      updated: 0,
    };
    // 어느 시안을 열거나 적용하더라도 gui.rpy에서 직접 고친 값을 되돌리지 않도록 모두 합친다.
    const merges = new Map<string, ExternalGuiMerge>();
    for (const [i, doc] of docs.entries()) {
      if (!external || doc.data.kind !== "gui") continue;
      const merge = mergeExternalGuiEdits(doc.data.spec, external.guiRpy, external.lastApplied);
      merges.set(doc.id, merge);
      if (merge.spec !== doc.data.spec)
        docs[i] = { ...doc, data: { kind: "gui", spec: merge.spec, css: serializeGuiCss(merge.spec) } };
    }
    if (!docs.some((d) => d.data.kind === "gui")) docs.push(base);
    docs.sort((a,b)=>b.updated-a.updated);
    set({
      docs,
      ready: true,
      error: invalid ? invalid + "개 작업본을 읽지 못했습니다. 원본 파일은 유지됩니다." : "",
    });
    const first = docs.find(d=>d.id===last)??docs.find(d=>d.data.kind==="gui")!
    install(first,true);
    return merges.get((first.data.kind === "gui" ? first : docs.find((d) => d.data.kind === "gui"))!.id);
  } catch (e) {
    if (token === loadToken) fail(e);
  }
}
export async function saveDraft(target = get().current) {
  const { root, current, busy } = get();
  if (!target || !root || busy || editor.getState().projectIndex?.root_path !== root) return false;
  if (!target.updated) target = { ...target, updated: Date.now() };
  if (target.data.kind !== "gui" && !target.data.settings) {
    fail("에셋을 불러온 뒤 저장하세요.");
    return false;
  }
  clearTimeout(timer);
  set({ busy: true, error: "" });
  try {
    await writeDraft(root, groupOf(target), target.id, target);
    if (root !== get().root) return false;
    const editedMidSave = current !== get().current;
    if (!editedMidSave) {
      await writeDraft(root, "recovery", target.id, null);
      if (root !== get().root) return false;
    }
    set({ docs: [target, ...get().docs.filter((x) => x.id !== target.id)] });
    if (editedMidSave) {
      schedule();
      editor.getState().setStatus(target.name + " 저장됨 (저장 중 추가 수정됨)");
      return false;
    }
    if (current?.id !== target.id) install(target, true, true);
    else
      set({
        current: target,
        dirty: false,
        savedAt: target.updated,
        revision: target.id + "-" + target.updated,
        rename: null,
      });
    editor.getState().setStatus(target.name + " 저장됨");
    return true;
  } catch (e) {
    if (root === get().root) {
      fail(e);
      schedule();
    }
    return false;
  } finally {
    if (root === get().root) set({ busy: false });
  }
}
export async function leaveDraft() {
  const { root, busy, dirty, current } = get();
  if (busy) return false;
  if (!dirty || !current) return true;
  const choice = await confirmUnsaved({
    title: "저장하지 않은 시안",
    message: "‘" + current.name + "’ 변경 사항을 저장하고 이동할까요?",
    saveLabel: "저장",
    discardLabel: "버리기",
    cancelLabel: "취소",
  });
  if (choice === "cancel") return false;
  if (root !== get().root || get().current?.id !== current.id) return false;
  if (choice === "save") return saveDraft();
  clearTimeout(timer);
  set({ busy: true, dirty: false });
  try {
    await writeDraft(root, "recovery", current.id, null);
    return true;
  } catch (e) {
    if (root === get().root) {
      set({ dirty: true });
      fail(e);
      schedule();
    }
    return false;
  } finally {
    if (root === get().root) set({ busy: false });
  }
}
export async function chooseDraft(d: Draft) {
  const root = get().root;
  if (d.id !== get().current?.id && (await leaveDraft()) && root === get().root) install(d, true);
}
export async function nameDraft(name: string) {
  const { root, current, rename, docs } = get();
  if (!current || get().busy || !name.trim() || !rename) return;
  if (
    docs.some(
      (d) => d.data.kind === "gui" && d.name === name.trim() && (rename !== "rename" || d.id !== current.id),
    )
  ) {
    fail("이미 사용 중인 이름입니다.");
    return;
  }
  if (rename === "rename") {
    await saveDraft({ ...current, name: name.trim() });
    return;
  }
  const preset = getGuiPreset("renpy-default");
  const spec = scaleGuiSpec(preset, editor.getState().activeGuiDesign?.resolution ?? preset.resolution);
  const data: DraftData = rename === "new" ? { kind: "gui", spec, css: serializeGuiCss(spec) } : current.data;
  if (rename === "new" && !(await leaveDraft())) return;
  if (root !== get().root) return;
  const base = get().docs.find((d) => d.id === "base" && !d.updated);
  if (base && get().docs.some(d=>d.id===base.id&&!d.updated)) {
    const snapshot = { ...base, updated: Date.now() };
    try {
      await writeDraft(root, "designs", snapshot.id, snapshot);
      if (root !== get().root) return;
    } catch (e) {
      fail(e);
      return;
    }
    set({ docs: get().docs.map((x) => (x.id === snapshot.id ? snapshot : x)) });
  }
  const saved = await saveDraft(newDraft(name.trim(), data));
  if (saved && rename === "duplicate" && current.id !== get().current?.id && root === get().root)
    await writeDraft(root, "recovery", current.id, null).catch(fail);
}
export async function deleteDraft() {
  const { root, current, docs } = get();
  if (
    !current ||
    get().busy ||
    (current.data.kind === "gui" && docs.filter((d) => d.data.kind === "gui").length < 2)
  )
    return;
  const ok = await confirmAction({
    title: "작업본 삭제",
    message: "‘" + current.name + "’ 작업본을 삭제할까요? 게임 파일은 유지됩니다.",
    confirmLabel: "삭제",
    cancelLabel: "취소",
    danger: true,
  });
  if (!ok || root !== get().root || get().current?.id !== current.id) return;
  clearTimeout(timer);
  set({ busy: true, error: "" });
  try {
    await writeDraft(root, "recovery", current.id, null);
    if (root !== get().root) return;
    await writeDraft(root, groupOf(current), current.id, null);
    if (root !== get().root) return;
    const rest = get().docs.filter((d) => d.id !== current.id);
    const next = rest.find((d) => d.data.kind === "gui");
    set({ docs: rest });
    if (next) install(next, true);
  } catch (e) {
    if (root === get().root) fail(e);
  } finally {
    if (root === get().root) set({ busy: false });
  }
}
export async function openMedia(kind: MediaKind, path: string) {
  if (!get().ready || get().busy) return;
  const root = get().root;
  const d = get().docs.find((x) => x.data.kind === kind && x.data.path === path);
  const data = get().current?.data;
  if (data?.kind !== kind || data.path !== path) {
    if (!(await leaveDraft()) || root !== get().root) return;
    const latest = get().docs.find((x) => x.data.kind === kind && x.data.path === path);
    install(latest ?? d ?? newDraft(path.split("/").pop()!, { kind, path }), true);
  }
  editor.getState().setWorkspace("gui");
}
export function appliedLabel(state: Workbench) {
  const count = Object.values(state.applied).filter((v) => v === state.revision && v).length;
  return count === 3 ? "게임 적용됨" : count ? "일부 적용됨" : "게임 미적용";
}

export async function openDesign() {
  if (!get().ready || get().busy) return;
  const root = get().root;
  const d = get().docs.find((x) => x.data.kind === "gui");
  if (!d) return;
  if (get().current?.data.kind !== "gui") {
    if (!(await leaveDraft()) || root !== get().root) return;
    const latest = get().docs.find((x) => x.data.kind === "gui") ?? d;
    install(latest, true);
  }
  editor.getState().setWorkspace("gui");
}

export async function remapMovedAssetDraft(kind: MediaKind, fromRel: string, toRel: string) {
  const { root, docs } = get();
  if (!root || fromRel === toRel) return;
  const nextName = toRel.split("/").pop() ?? toRel;
  const idsToRemap = docs
    .filter((d) => d.data.kind === kind && d.data.path === fromRel)
    .map((d) => d.id);
  const curAtStart = get().current;
  const remapCurrent = curAtStart && curAtStart.data.kind === kind && curAtStart.data.path === fromRel;
  if (remapCurrent && !idsToRemap.includes(curAtStart.id)) {
    idsToRemap.push(curAtStart.id);
  }
  for (const id of idsToRemap) {
    if (root !== get().root) return;
    const latestDoc = get().docs.find((x) => x.id === id);
    if (latestDoc && latestDoc.data.kind === kind && latestDoc.data.path === fromRel) {
      const next: Draft = {
        ...latestDoc,
        name: nextName,
        data: { ...latestDoc.data, path: toRel },
      };
      try {
        await writeDraft(root, groupOf(next), next.id, next);
      } catch (e) {
        fail(e);
      }
      if (root !== get().root) return;
      set({
        docs: get().docs.map((x) => (x.id === id ? next : x)),
      });
    }
    const latestCur = get().current;
    if (latestCur && latestCur.id === id && latestCur.data.kind === kind && latestCur.data.path === fromRel) {
      const nextCur: Draft = {
        ...latestCur,
        name: nextName,
        data: { ...latestCur.data, path: toRel },
      };
      set({ current: nextCur });
      if (get().dirty) {
        void writeDraft(root, "recovery", nextCur.id, nextCur).catch(fail);
      } else {
        void writeDraft(root, "recovery", nextCur.id, null).catch(fail);
      }
    }
  }
}

