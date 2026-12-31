import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setConfirmTestHandler } from "./confirmDialog";
import { newDraft, type Draft } from "./drafts";
import { getGuiPreset, serializeGuiCss } from "./guiDesign";
import { defineMap } from "./guiExternalEdits";
import { readScriptRecords, saveLiveScriptRecord } from "./scriptRecovery";
import type { ProjectIndex, ScriptFilePayload } from "./types";
import { flushScriptRecovery, useEditorStore } from "../store/editorStore";
import { initBench, updateDraft, useBench } from "../store/workbench";

const writes: [string, string, "write" | "delete"][] = [];
const stored: Record<string, Draft[]> = { designs: [], "asset-edits": [], recovery: [] };
const disk = new Map<string, string>();
const backend = {
  openProject: vi.fn(),
  deleteManagedProject: vi.fn(),
};

vi.mock("./drafts", async () => {
  const actual = await vi.importActual<typeof import("./drafts")>("./drafts");
  return {
    ...actual,
    listDrafts: async (_root: string, group: string) => stored[group].map((d) => JSON.stringify(d)),
    writeDraft: async (_root: string, group: string, id: string, doc: Draft | null) => {
      writes.push([group, id, doc ? "write" : "delete"]);
      stored[group] = [...stored[group].filter((d) => d.id !== id), ...(doc ? [doc] : [])];
    },
  };
});

vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  const { parseScript } = await vi.importActual<typeof import("./renpyParser")>("./renpyParser");
  const payload = (rel: string): ScriptFilePayload => {
    const content = disk.get(rel);
    if (content === undefined) throw new Error("없는 파일");
    return { rel_path: rel, content, blocks: parseScript(content), content_hash: `h:${content}` };
  };
  return {
    ...actual,
    isTauri: () => false,
    openProject: (path: string) => backend.openProject(path),
    openSampleProject: () => backend.openProject("/sample"),
    deleteManagedProject: (path: string) => backend.deleteManagedProject(path),
    readScriptFile: async (_root: string, rel: string) => payload(rel),
    saveScriptFile: async (_root: string, rel: string, content: string) => {
      disk.set(rel, content);
      return payload(rel);
    },
    buildProjectGraph: async () => ({ nodes: [], edges: [], warnings: [] }),
    computeSceneState: async () => null,
    listManagedProjects: async () => [],
    readProjectGuiDesign: async (root: string) => ({
      project_root: root,
      gui_rpy_content: "",
      saved_design_json: null,
      fonts: [],
      has_backup: false,
      resolution_width: 1280,
      resolution_height: 720,
    }),
  };
});

const index = (root: string): ProjectIndex => ({
  name: root,
  root_path: root,
  game_path: `${root}/game`,
  scripts: Array.from(disk.keys(), (rel_path) => ({ rel_path, labels: [] })),
  images: [],
  audio: [],
  characters: [],
  asset_folders: [],
});

function guiDraft(id: string, updated: number, name = id): Draft {
  const spec = getGuiPreset("renpy-default");
  return { ...newDraft(name, { kind: "gui", spec, css: serializeGuiCss(spec) }), id, updated };
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

let root = "";
let seq = 0;

beforeEach(() => {
  root = `/p${++seq}`;
  writes.length = 0;
  stored.designs = [];
  stored["asset-edits"] = [];
  stored.recovery = [];
  disk.clear();
  disk.set("script.rpy", "label start:\n    return\n");
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  backend.openProject.mockReset().mockImplementation(async (path: string) => index(path));
  backend.deleteManagedProject.mockReset().mockResolvedValue(undefined);
  useBench.setState({ dirty: false, busy: false, current: null, root: "" });
  useEditorStore.setState({
    projectIndex: index(root),
    activeFile: null,
    content: "",
    savedContent: "",
    dirty: false,
    encodingWarning: null,
    allScriptContents: {},
    undoStack: [],
    redoStack: [],
  });
});

afterEach(() => {
  setConfirmTestHandler(null);
  useEditorStore.setState({ dirty: false });
  useBench.setState({ dirty: false });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("GUI draft recovery prompt", () => {
  const spec = getGuiPreset("renpy-default");

  it("keeps the recovery file when postponed and does not ask again in the same session", async () => {
    const rec = guiDraft("rec-later", 100);
    stored.recovery = [rec];
    const asked = vi.fn(() => "cancel" as const);
    setConfirmTestHandler(asked);
    await initBench(root, spec);
    expect(stored.recovery).toEqual([rec]);
    await initBench(root, spec);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("moves a postponed recovery aside when the saved draft with the same id stays editable", async () => {
    stored.designs = [guiDraft("same", 10)];
    stored.recovery = [guiDraft("same", 20)];
    setConfirmTestHandler(() => "cancel");
    await initBench(root, spec);
    expect(stored.recovery).toHaveLength(1);
    expect(stored.recovery[0].id).not.toBe("same");
  });

  it("deletes only on discard, after a restore, or when older than the saved draft", async () => {
    stored.recovery = [guiDraft("gone", 100)];
    setConfirmTestHandler(() => "discard");
    await initBench(root, spec);
    expect(stored.recovery).toEqual([]);
    expect(stored.designs).toEqual([]);

    stored.recovery = [guiDraft("back", 100, "여름")];
    setConfirmTestHandler(() => "save");
    await initBench(root, spec);
    expect(stored.recovery).toEqual([]);
    expect(stored.designs.map((d) => d.name)).toEqual(["여름"]);

    const asked = vi.fn(() => "cancel" as const);
    setConfirmTestHandler(asked);
    stored.designs = [guiDraft("old", 200)];
    stored.recovery = [guiDraft("old", 100)];
    await initBench(root, spec);
    expect(asked).not.toHaveBeenCalled();
    expect(stored.recovery).toEqual([]);
  });

  it("reschedules a recovery write that fired while busy", async () => {
    await initBench(root, spec);
    vi.useFakeTimers();
    const changed = { ...spec, name: "변경" };
    updateDraft({ kind: "gui", spec: changed, css: serializeGuiCss(changed) });
    useBench.setState({ busy: true });
    await vi.advanceTimersByTimeAsync(3100);
    expect(stored.recovery).toEqual([]);
    useBench.setState({ busy: false });
    await vi.advanceTimersByTimeAsync(3100);
    expect(stored.recovery).toHaveLength(1);
  });

  it("merges hand edits into the draft that was applied to the game", async () => {
    stored.designs = [guiDraft("look", 50)];
    const lastApplied = defineMap(spec);
    await initBench(root, spec, { variables: "look-50" }, { guiRpy: "define gui.text_size = 41\n", lastApplied });
    const data = useBench.getState().current?.data;
    expect(data?.kind === "gui" && data.spec.typography.textSize).toBe(41);
    expect(useBench.getState().dirty).toBe(false);
  });
});

describe("script recovery", () => {
  const edited = 'label start:\n    "edited"\n    return\n';

  it("records a dirty buffer and clears it after saving", async () => {
    await useEditorStore.getState().openFile("script.rpy");
    useEditorStore.getState().setContentFromEditor(edited);
    expect(flushScriptRecovery()).toBe(true);
    expect(readScriptRecords(root)[0]).toMatchObject({ path: "script.rpy", content: edited, live: true });
    await useEditorStore.getState().saveActiveFile();
    expect(readScriptRecords(root)).toEqual([]);
  });

  const leaveRecord = (content = edited, baseHash: string | null = null) =>
    saveLiveScriptRecord(root, {
      path: "script.rpy",
      content,
      baseHash: baseHash ?? `h:${disk.get("script.rpy")}`,
      hasBom: false,
      lineEnding: "lf",
      cursorLine: 1,
    });

  it("restores as an unsaved buffer without writing to disk", async () => {
    leaveRecord();
    const before = disk.get("script.rpy");
    setConfirmTestHandler((req) => (req.title === "스크립트 복구" ? "save" : "cancel"));
    expect(await useEditorStore.getState().openProjectPath(root)).toBe(true);
    await vi.waitFor(() => expect(useEditorStore.getState().content).toBe(edited));
    expect(useEditorStore.getState().dirty).toBe(true);
    expect(disk.get("script.rpy")).toBe(before);
    await vi.waitFor(() => expect(readScriptRecords(root).map((r) => r.live)).toEqual([true]));
  });

  it("keeps the record on 나중에, drops it on 버리기, and mentions disk changes", async () => {
    leaveRecord(edited, "h:다른 내용");
    let message = "";
    setConfirmTestHandler((req) => {
      message = req.message;
      return "cancel";
    });
    await useEditorStore.getState().openProjectPath(root);
    await vi.waitFor(() => expect(message).toContain("디스크의 파일이 바뀌었습니다"));
    await tick();
    expect(readScriptRecords(root)).toHaveLength(1);
    expect(useEditorStore.getState().dirty).toBe(false);

    // 보관한 복구본은 같은 파일을 새로 편집·저장해도 남는다.
    useEditorStore.getState().setContentFromEditor("label start:\n    pass\n");
    flushScriptRecovery();
    await useEditorStore.getState().saveActiveFile();
    expect(readScriptRecords(root).map((r) => r.content)).toEqual([edited]);

    root = `${root}-b`;
    leaveRecord();
    setConfirmTestHandler(() => "discard");
    await useEditorStore.getState().openProjectPath(root);
    await vi.waitFor(() => expect(readScriptRecords(root)).toEqual([]));
  });
});

describe("saving after a recovery over a changed file", () => {
  const base = () => {
    flushScriptRecovery();
    return readScriptRecords(root).find((r) => r.live)?.baseHash;
  };

  it("compares with the old base only while the recovered text is part of the edits", async () => {
    const store = () => useEditorStore.getState();
    const disk0 = disk.get("script.rpy")!;
    const recovered = `${disk0}# 복구\n`;
    saveLiveScriptRecord(root, {
      path: "script.rpy", content: recovered, baseHash: "h:old", hasBom: false, lineEnding: "lf", cursorLine: 1,
    });
    setConfirmTestHandler((req) => (req.title === "스크립트 복구" ? "save" : "cancel"));
    await store().openProjectPath(root);
    await vi.waitFor(() => expect(store().statusMessage).toContain("복구했습니다"));
    expect(base()).toBe("h:old");
    store().setContentFromEditor(`${recovered}# 더\n`);
    expect(base()).toBe("h:old");
    store().undo();
    store().undo();
    expect(store().dirty).toBe(false);
    store().redo();
    expect(base()).toBe("h:old");
    store().undo();
    store().setContentFromEditor(`${disk0}# 새 편집\n`);
    expect(base()).toBe(`h:${disk0}`);
  });
});

describe("dirty state around project switches", () => {
  const typed = "label start:\n    pass\n";

  it("keeps unsaved edits when deleting the open project fails", async () => {
    await useEditorStore.getState().openFile("script.rpy");
    useEditorStore.getState().setContentFromEditor(typed);
    backend.deleteManagedProject.mockRejectedValueOnce(new Error("잠긴 파일"));
    expect(await useEditorStore.getState().deleteManagedProject(root)).toBe(false);
    expect(useEditorStore.getState().dirty).toBe(true);
    expect(useEditorStore.getState().lastProjectError).toBe("잠긴 파일");
  });

  it("asks again about text typed while the next project was loading", async () => {
    await useEditorStore.getState().openFile("script.rpy");
    backend.openProject.mockImplementationOnce(async (path: string) => {
      useEditorStore.getState().setContentFromEditor(typed);
      return index(path);
    });
    const asked = vi.fn(() => "cancel" as const);
    setConfirmTestHandler(asked);
    expect(await useEditorStore.getState().openProjectPath("/next")).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(useEditorStore.getState().content).toBe(typed);
    expect(useEditorStore.getState().projectIndex?.root_path).toBe(root);
    expect(useEditorStore.getState().lastProjectError).toBeNull();
  });

  it("asks only once when the edits were already discarded", async () => {
    await useEditorStore.getState().openFile("script.rpy");
    useEditorStore.getState().setContentFromEditor(typed);
    const asked = vi.fn(() => "discard" as const);
    setConfirmTestHandler(asked);
    expect(await useEditorStore.getState().openProjectPath("/next")).toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("exposes the reason a project failed to open", async () => {
    backend.openProject.mockRejectedValueOnce("game 폴더가 없습니다");
    expect(await useEditorStore.getState().openProjectPath("/bad")).toBe(false);
    expect(useEditorStore.getState().lastProjectError).toBe("game 폴더가 없습니다");
  });
});
