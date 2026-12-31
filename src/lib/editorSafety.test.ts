import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setConfirmTestHandler } from "./confirmDialog";
import { getGuiPreset } from "./guiDesign";
import type { CharacterDef, ScriptFilePayload } from "./types";
import { type CreateOutcome, useEditorStore } from "../store/editorStore";

const disk = new Map<string, string>();
const readGate: { wait: Promise<void> | null } = { wait: null };
const save = vi.fn();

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
    readScriptFile: async (_root: string, rel: string) => {
      if (rel === "slow.rpy") await readGate.wait;
      return payload(rel);
    },
    saveScriptFile: async (...args: unknown[]) => {
      await save(...args);
      disk.set(args[1] as string, args[2] as string);
      return payload(args[1] as string);
    },
    moveAssetFile: async (_root: string, from: string, folder: string) => ({
      from,
      to: `${folder}/${from.split("/").pop()}`,
      index: useEditorStore.getState().projectIndex,
    }),
    openProject: async () => useEditorStore.getState().projectIndex,
    buildProjectGraph: async () => ({ nodes: [], edges: [], warnings: [] }),
    computeSceneState: async () => null,
  };
});

const store = () => useEditorStore.getState();

function openBuffer(file: string, content: string) {
  disk.set(file, content);
  useEditorStore.setState((s) => ({
    activeFile: file,
    content,
    savedContent: content,
    fileDiskHash: `h:${content}`,
    allScriptContents: { ...s.allScriptContents, [file]: content },
    dirty: false,
    undoStack: [],
    redoStack: [],
    cursorLine: 1,
    cursorCol: 1,
  }));
}

beforeEach(() => {
  disk.clear();
  save.mockReset();
  readGate.wait = null;
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  useEditorStore.setState({
    projectIndex: {
      name: "P",
      root_path: "/p",
      game_path: "/p/game",
      scripts: [],
      images: [],
      audio: [],
      characters: [],
      asset_folders: [],
    },
    allScriptContents: {},
    encodingWarning: null,
    activeWorkspace: "editor",
    statusMessage: null,
  });
});

afterEach(() => {
  setConfirmTestHandler(null);
  useEditorStore.setState({ dirty: false });
  vi.unstubAllGlobals();
});

describe("files the app rewrites", () => {
  it("asks to save a dirty target first and aborts on cancel", async () => {
    openBuffer("gui.rpy", "define gui.a = 1\n");
    store().setContentFromEditor("define gui.a = 2\n");
    expect(await store().ensureTargetsClean(["options.rpy"])).toBe(true);
    setConfirmTestHandler(() => false);
    expect(await store().ensureTargetsClean(["gui.rpy"])).toBe(false);
    expect(store().dirty).toBe(true);
    setConfirmTestHandler(() => true);
    expect(await store().ensureTargetsClean(["gui.rpy"])).toBe(true);
    expect(disk.get("gui.rpy")).toBe("define gui.a = 2\n");
  });

  it("drops undo history when a reload replaces the open buffer", async () => {
    openBuffer("gui.rpy", "define gui.a = 1\n");
    store().setContentFromEditor("define gui.a = 2\n");
    await store().saveActiveFile();
    expect(store().undoStack).toHaveLength(1);
    disk.set("gui.rpy", "define gui.a = 3\n");
    await store().reloadConfigFilesIfOpen();
    store().undo();
    expect(store().content).toBe("define gui.a = 3\n");
  });

  it("asks before recreating a file deleted outside the app", async () => {
    openBuffer("a.rpy", "label a:\n    pass\n");
    store().setContentFromEditor("label a:\n    return\n");
    save.mockRejectedValue(new Error("EXTERNAL_MISSING:a.rpy"));
    setConfirmTestHandler(() => false);
    expect(await store().saveActiveFile()).toBe(false);
    expect(store().dirty).toBe(true);
    save.mockRejectedValueOnce(new Error("EXTERNAL_MISSING:a.rpy")).mockResolvedValue(undefined);
    setConfirmTestHandler(() => true);
    expect(await store().saveActiveFile()).toBe(true);
    expect(save).toHaveBeenLastCalledWith("/p", "a.rpy", expect.any(String), expect.objectContaining({ force: true }));
  });
});

describe("character definitions", () => {
  const orig: CharacterDef = {
    var_name: "s",
    display_name: "Sylvie",
    color: null,
    image_tag: null,
    file: "script.rpy",
    line: 1,
  };
  const next = { display_name: "Sylvia", color: null, image_tag: null };

  it("never edits another definition that moved onto the stale line", async () => {
    const source = 'define m = Character("Me")\n';
    openBuffer("script.rpy", source);
    expect(await store().updateCharacterDef(orig, next)).toBe(false);
    expect(store().content).toBe(source);
    expect(store().statusMessage).toContain("define s");

    openBuffer("other.rpy", "label x:\n    pass\n");
    expect(await store().updateCharacterDef(orig, next)).toBe(false);
    expect(disk.get("script.rpy")).toBe(source);
  });

  it("finds the moved definition and adds no colour", async () => {
    openBuffer("script.rpy", 'define m = Character("Me")\ndefine s = Character("Sylvie")\n');
    expect(await store().updateCharacterDef(orig, next)).toBe(true);
    expect(store().content).toBe('define m = Character("Me")\ndefine s = Character("Sylvia")\n');
  });
});

it("lets a click on the open file cancel a slower open", async () => {
  openBuffer("a.rpy", "label a:\n    pass\n");
  disk.set("slow.rpy", "label b:\n    pass\n");
  let release = () => {};
  readGate.wait = new Promise((r) => (release = r));
  const slow = store().openFile("slow.rpy");
  expect(await store().openFile("a.rpy")).toBe(true);
  release();
  expect(await slow).toBe(false);
  expect(store().activeFile).toBe("a.rpy");
});

it("drops characters that existed only in a discarded or undone buffer", async () => {
  const source = "label a:\n    pass\n";
  const ghost = { var_name: "ghost", display_name: "Ghost", color: null, image_tag: null, file: "a.rpy", line: 1 };
  const names = () => store().projectIndex!.characters.map((c) => c.var_name);
  const insertGhost = () => {
    openBuffer("a.rpy", source);
    store().setContentFromEditor(`define ghost = Character("Ghost")\n${source}`);
    useEditorStore.setState((s) => ({ projectIndex: { ...s.projectIndex!, characters: [ghost] } }));
  };
  disk.set("b.rpy", "label b:\n    pass\n");
  setConfirmTestHandler(() => "discard");
  insertGhost();
  expect(await store().openFile("b.rpy")).toBe(true);
  expect(names()).toEqual([]);

  insertGhost();
  store().undo();
  await vi.waitFor(() => expect(names()).toEqual([]));
  store().redo();
  await vi.waitFor(() => expect(names()).toEqual(["ghost"]));
});

it("tells a cancelled script creation from a failed one", async () => {
  openBuffer("a.rpy", "label a:\n    pass\n");
  store().setContentFromEditor("label a:\n    return\n");
  setConfirmTestHandler(() => "cancel");
  const outcome: CreateOutcome = {};
  expect(await store().createNewScript("b.rpy", "", outcome)).toBe(false);
  expect(outcome.status).toBe("cancelled");
});

describe("moving a referenced asset", () => {
  const bgm = "audio/bgm/theme.ogg";

  it("updates clean, dirty and inactive scripts", async () => {
    openBuffer("other.rpy", `label o:\n    play music "${bgm}"\n`);
    openBuffer("a.rpy", `label a:\n    play music "<loop 2>${bgm}"\n`);
    store().setContentFromEditor(`label a:\n    play music "<loop 2>${bgm}"\n    pass\n`);
    expect((await store().previewAssetMoveReferences(bgm)).refs).toEqual([
      { file: "a.rpy", line: 2, text: `play music "<loop 2>${bgm}"` },
      { file: "other.rpy", line: 2, text: `play music "${bgm}"` },
    ]);
    await store().moveAssetFile("audio", bgm, "audio/music", { updateReferences: true });
    expect(disk.get("other.rpy")).toBe('label o:\n    play music "audio/music/theme.ogg"\n');
    expect(store().content).toContain('"<loop 2>audio/music/theme.ogg"');
    expect(store().dirty).toBe(true);
    expect(disk.get("a.rpy")).toContain(bgm);
    store().undo();
    expect(store().content).toContain(bgm);
  });

  it("covers translations and scripts that were never opened", async () => {
    openBuffer("a.rpy", "label a:\n    pass\n");
    disk.set("tl/en/a.rpy", `voice "${bgm}"\n`);
    disk.set("late.rpy", `play music "${bgm}"\n`);
    const before = store().projectIndex!;
    const scripts = ["a.rpy", "tl/en/a.rpy", "late.rpy", "broken.rpy"].map((rel_path) => ({ rel_path, labels: [] }));
    useEditorStore.setState({ projectIndex: { ...before, scripts }, allScriptContents: {} });
    const preview = await store().previewAssetMoveReferences(bgm);
    expect(preview.refs.map((r) => r.file)).toEqual(["late.rpy", "tl/en/a.rpy"]);
    expect(preview.unread).toEqual(["broken.rpy"]);
    await store().moveAssetFile("audio", bgm, "audio/music", { updateReferences: true });
    expect(disk.get("tl/en/a.rpy")).toBe('voice "audio/music/theme.ogg"\n');
    expect(disk.get("late.rpy")).toBe('play music "audio/music/theme.ogg"\n');
    expect(store().statusMessage).toContain("broken.rpy");
    expect(store().allScriptContents).not.toHaveProperty("tl/en/a.rpy");
    useEditorStore.setState({ projectIndex: before });
  });

  it("leaves scripts alone without the option", async () => {
    openBuffer("a.rpy", `label a:\n    play music "${bgm}"\n`);
    await store().moveAssetFile("audio", bgm, "audio/music");
    expect(store().content).toContain(bgm);
  });
});

describe("GUI undo grouping", () => {
  it("merges rapid edits of one control but not of different controls", () => {
    const base = getGuiPreset("renpy-default");
    useEditorStore.setState({ activeGuiDesign: base, guiPast: [], guiFuture: [] });
    const edit = (change: (s: typeof base) => void) => {
      const next = structuredClone(store().activeGuiDesign!);
      change(next);
      store().setActiveGuiDesign(next);
    };
    for (const c of ["#100000", "#200000", "#300000"]) edit((s) => { s.palette.accent = c; });
    expect(store().guiPast).toHaveLength(1);
    edit((s) => { s.palette.hover = "#123456"; });
    expect(store().guiPast).toHaveLength(2);
    vi.useFakeTimers({ now: Date.now() + 1000 });
    edit((s) => { s.palette.hover = "#654321"; });
    vi.useRealTimers();
    expect(store().guiPast).toHaveLength(3);
    expect(store().guiPast[0].activeGuiDesign?.palette.accent).toBe(base.palette.accent);
  });
});

describe("learning snippets", () => {
  const source = 'define e = Character("E")\n\nlabel start:\n    e "hi"\n    return\n';

  it("puts declarations at the top, labels at the end, and story lines at body indent", async () => {
    openBuffer("script.rpy", source);
    useEditorStore.setState({ cursorLine: 4 });
    await store().insertSnippetAndFocus('define s = Character("S")');
    expect(store().content.split("\n").slice(0, 2)).toEqual([
      'define e = Character("E")',
      'define s = Character("S")',
    ]);

    openBuffer("script.rpy", source);
    await store().insertSnippetAndFocus("label start:\n    return");
    expect(store().content.startsWith(source)).toBe(true);
    expect(store().content.match(/^label \w+/gm)).toHaveLength(2);
    expect(new Set(store().content.match(/^label \w+/gm)).size).toBe(2);

    openBuffer("script.rpy", source);
    useEditorStore.setState({ cursorLine: 3 });
    await store().insertSnippetAndFocus("scene bg room\nwith fade");
    expect(store().content).toContain("label start:\n    scene bg room\n    with fade\n");
  });

  it("does nothing where a story line is illegal", async () => {
    openBuffer("script.rpy", source);
    useEditorStore.setState({ cursorLine: 1 });
    await store().insertSnippetAndFocus('"hello"');
    expect(store().content).toBe(source);
    expect(store().statusMessage).toContain("넣을 수 없습니다");
  });
});
