import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePaletteQuery } from "./commands";
import { getGuiPreset, parseGuiCss, serializeGuiCss } from "./guiDesign";
import { applyEditPatch } from "./renpyParser";
import { setConfirmTestHandler } from "./confirmDialog";
import { useEditorStore } from "../store/editorStore";

const mockReadScriptFile = vi.fn();
const mockSaveScriptFile = vi.fn();

vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  return {
    ...actual,
    isTauri: () => false,
    readScriptFile: (...args: unknown[]) => mockReadScriptFile(...args),
    saveScriptFile: (...args: unknown[]) => mockSaveScriptFile(...args),
    computeSceneState: async () => ({
      background: null,
      sprites: [],
      music: null,
      speaker: null,
      dialogue_text: null,
      active_label: "start",
      line: 1,
    }),
  };
});

describe("v0.3.1 stabilization regressions", () => {
  const prevWindow = (globalThis as { window?: Window }).window;

  beforeEach(() => {
    mockReadScriptFile.mockReset();
    mockSaveScriptFile.mockReset();
    mockSaveScriptFile.mockImplementation(async (_root: string, rel: string, content: string) => ({
      rel_path: rel,
      content,
      blocks: [],
      encoding_warning: null,
    }));
    setConfirmTestHandler(null);
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        confirm: () => true,
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
      },
    });
    useEditorStore.setState({
      projectIndex: {
        name: "Proj",
        root_path: "/p1",
        game_path: "/p1/game",
        scripts: [],
        images: [],
        audio: [],
        characters: [],
        asset_folders: [],
      },
      activeFile: "gui.rpy",
      content: "define gui.accent = '#111111'\n",
      savedContent: "define gui.accent = '#111111'\n",
      allScriptContents: { "gui.rpy": "define gui.accent = '#111111'\n" },
      blocks: [],
      encodingWarning: null,
      dirty: false,
      undoStack: [],
      redoStack: [],
      cursorLine: 1,
      cursorCol: 1,
      statusMessage: null,
    });
  });

  afterEach(() => {
    setConfirmTestHandler(null);
    if (prevWindow === undefined) {
      delete (globalThis as { window?: Window }).window;
    } else {
      Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
    }
  });

  it("preserves 0deg gradient, --gui-muted, and quickMenu.selectedColor in CSS roundtrip", () => {
    const spec = getGuiPreset("renpy-default");
    spec.textbox.background = {
      mode: "gradient",
      color: "#112233",
      gradientEnd: "#445566",
      gradientAngle: 0,
      opacity: 0.9,
    };
    spec.palette.muted = "#123456";
    spec.quickMenu.selectedColor = "#abcdef";

    const css = serializeGuiCss(spec);
    expect(css).toContain("linear-gradient(0deg,");
    expect(css).toContain("--gui-muted: #123456;");
    expect(css).toContain(".quick-menu.is-selected");

    const { spec: parsed } = parseGuiCss(css, getGuiPreset("renpy-default"));
    expect(parsed.textbox.background.gradientAngle).toBe(0);
    expect(parsed.palette.muted).toBe("#123456");
    expect(parsed.quickMenu.selectedColor).toBe("#abcdef");
  });

  it("rejects out-of-bounds patches in applyEditPatch", () => {
    expect(() =>
      applyEditPatch('label start:\n    "hi"\n', {
        op: "delete",
        start_line: 10,
        end_line: 12,
      }),
    ).toThrow();
    expect(() =>
      applyEditPatch('label start:\n    "hi"\n', {
        op: "replace",
        start_line: 3,
        end_line: 1,
        replacement: "bad",
      }),
    ).toThrow();
  });

  it("resets CommandPalette mode to files when deleting > or : prefix", () => {
    expect(parsePaletteQuery(">save", "files").mode).toBe("commands");
    expect(parsePaletteQuery(":12", "files").mode).toBe("line");
    expect(parsePaletteQuery("script", "files")).toEqual({ mode: "files", term: "script" });
    expect(parsePaletteQuery("", "files")).toEqual({ mode: "files", term: "" });
  });

  it("does not overwrite dirty active gui.rpy on reloadConfigFilesIfOpen", async () => {
    useEditorStore.setState({
      activeFile: "gui.rpy",
      content: "define gui.accent = '#dirty'\n",
      allScriptContents: { "gui.rpy": "define gui.accent = '#dirty'\n" },
      dirty: true,
    });
    mockReadScriptFile.mockImplementation(async (_root: string, rel: string) => ({
      rel_path: rel,
      content: "define gui.accent = '#disk'\n",
      blocks: [],
    }));

    await useEditorStore.getState().reloadConfigFilesIfOpen();
    expect(useEditorStore.getState().content).toBe("define gui.accent = '#dirty'\n");
    expect(useEditorStore.getState().dirty).toBe(true);
    expect(useEditorStore.getState().allScriptContents["gui.rpy"]).toBe("define gui.accent = '#dirty'\n");
  });

  it("reverts discarded dirty edits in allScriptContents when switching files", async () => {
    setConfirmTestHandler(() => "discard");
    useEditorStore.setState({
      activeFile: "a.rpy",
      savedContent: 'label a:\n    "saved"\n',
      content: 'label a:\n    "unsaved"\n',
      allScriptContents: { "a.rpy": 'label a:\n    "unsaved"\n' },
      dirty: true,
    });
    mockReadScriptFile.mockResolvedValue({
      rel_path: "b.rpy",
      content: 'label b:\n    "hello"\n',
      blocks: [],
    });

    const ok = await useEditorStore.getState().openFile("b.rpy");
    expect(ok).toBe(true);
    expect(useEditorStore.getState().activeFile).toBe("b.rpy");
    expect(useEditorStore.getState().allScriptContents["a.rpy"]).toBe('label a:\n    "saved"\n');
  });

  it("supports cancel and save-then-switch in async confirmUnsaved on openFile (F-01)", async () => {
    useEditorStore.setState({
      activeFile: "a.rpy",
      savedContent: 'label a:\n    "saved"\n',
      content: 'label a:\n    "edited"\n',
      allScriptContents: { "a.rpy": 'label a:\n    "edited"\n' },
      dirty: true,
    });
    mockReadScriptFile.mockResolvedValue({
      rel_path: "b.rpy",
      content: 'label b:\n    "next"\n',
      blocks: [],
    });

    // Cancel keeps dirty edits and stays on a.rpy
    setConfirmTestHandler(() => "cancel");
    expect(await useEditorStore.getState().openFile("b.rpy")).toBe(false);
    expect(useEditorStore.getState().activeFile).toBe("a.rpy");
    expect(useEditorStore.getState().content).toBe('label a:\n    "edited"\n');
    expect(mockSaveScriptFile).not.toHaveBeenCalled();

    // Save persists a.rpy and opens b.rpy without double-prompting
    let promptCount = 0;
    setConfirmTestHandler(() => {
      promptCount += 1;
      return "save";
    });
    expect(await useEditorStore.getState().openFile("b.rpy")).toBe(true);
    expect(promptCount).toBe(1);
    expect(mockSaveScriptFile).toHaveBeenCalledWith("/p1", "a.rpy", 'label a:\n    "edited"\n');
    expect(useEditorStore.getState().activeFile).toBe("b.rpy");
  });

  it("blocks edits and saves when encodingWarning marks file read-only (F-08)", async () => {
    useEditorStore.setState({
      activeFile: "cp949.rpy",
      content: 's "ȳ"\n',
      savedContent: 's "ȳ"\n',
      encodingWarning: "비-UTF-8 인코딩 감지",
      dirty: false,
    });

    useEditorStore.getState().setContentFromEditor('s "changed"\n');
    expect(useEditorStore.getState().content).toBe('s "ȳ"\n');
    expect(useEditorStore.getState().dirty).toBe(false);

    const editOk = await useEditorStore.getState().applyEdit({
      op: "replace",
      start_line: 1,
      end_line: 1,
      replacement: 's "changed"',
    });
    expect(editOk).toBe(false);

    const saveOk = await useEditorStore.getState().saveActiveFile();
    expect(saveOk).toBe(false);
    expect(mockSaveScriptFile).not.toHaveBeenCalled();
  });

  it("ignores stale openFile responses after a newer openFile call", async () => {
    let resolveFirst!: (val: unknown) => void;
    const firstPromise = new Promise((res) => {
      resolveFirst = res;
    });
    mockReadScriptFile.mockImplementation((_root: string, rel: string) => {
      if (rel === "slow.rpy") return firstPromise;
      return Promise.resolve({
        rel_path: rel,
        content: 'label fast:\n    "ok"\n',
        blocks: [],
      });
    });

    const pSlow = useEditorStore.getState().openFile("slow.rpy");
    const pFast = useEditorStore.getState().openFile("fast.rpy");
    await pFast;
    resolveFirst({
      rel_path: "slow.rpy",
      content: 'label slow:\n    "stale"\n',
      blocks: [],
    });
    const slowOk = await pSlow;

    expect(slowOk).toBe(false);
    expect(useEditorStore.getState().activeFile).toBe("fast.rpy");
    expect(useEditorStore.getState().content).toBe('label fast:\n    "ok"\n');
  });
});
