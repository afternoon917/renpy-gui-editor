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
    expect(mockSaveScriptFile).toHaveBeenCalledWith(
      "/p1",
      "a.rpy",
      'label a:\n    "edited"\n',
      expect.objectContaining({ force: false }),
    );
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

describe("v0.3.2 part 2 regressions (F-06/F-07/F-09)", () => {
  const prevWindow = (globalThis as { window?: Window }).window;

  beforeEach(() => {
    mockReadScriptFile.mockReset();
    mockSaveScriptFile.mockReset();
    setConfirmTestHandler(null);
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
      },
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

  it("preserves CRLF and BOM on disk format and treats CRLF->LF identical text as clean (F-06)", async () => {
    const api = await import("./api");
    expect(api.detectLineEnding("a\r\nb\r\n")).toBe("crlf");
    expect(api.detectLineEnding("a\nb\n")).toBe("lf");

    const disk = api.formatTextForDisk('label s:\n    "hi"\n', "crlf", true);
    expect(disk).toBe('\uFEFFlabel s:\r\n    "hi"\r\n');
    expect(api.formatTextForDisk(disk, "crlf", true)).toBe(disk);

    // Loading a CRLF file and reverting an edit in LF clears dirty back to false
    useEditorStore.setState({
      activeFile: "crlf.rpy",
      content: 'label s:\r\n    "hi"\r\n',
      savedContent: 'label s:\r\n    "hi"\r\n',
      fileHasBom: true,
      fileLineEnding: "crlf",
      fileDiskHash: "h1",
      dirty: false,
      undoStack: [],
      redoStack: [],
      encodingWarning: null,
      activeWorkspace: "editor",
    });

    useEditorStore.getState().setContentFromEditor('label s:\n    "changed"\n');
    expect(useEditorStore.getState().dirty).toBe(true);
    useEditorStore.getState().setContentFromEditor('label s:\n    "hi"\n');
    expect(useEditorStore.getState().dirty).toBe(false);
  });

  it("handles EXTERNAL_CONFLICT with cancel, discard(reload), and force overwrite (F-07)", async () => {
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
      activeFile: "script.rpy",
      content: 'label start:\n    "local"\n',
      savedContent: 'label start:\n    "orig"\n',
      fileHasBom: false,
      fileLineEnding: "crlf",
      fileDiskHash: "old-hash",
      dirty: true,
      encodingWarning: null,
      activeWorkspace: "editor",
      consoleOpen: false,
    });

    // 1. Cancel keeps buffer dirty and does not force-open console
    mockSaveScriptFile.mockRejectedValueOnce(
      new Error("EXTERNAL_CONFLICT:디스크의 'script.rpy' 파일이 외부에서 변경되었습니다."),
    );
    setConfirmTestHandler(() => "cancel");
    const cancelOk = await useEditorStore.getState().saveActiveFile();
    expect(cancelOk).toBe(false);
    expect(useEditorStore.getState().dirty).toBe(true);
    expect(useEditorStore.getState().consoleOpen).toBe(false);
    expect(useEditorStore.getState().content).toBe('label start:\n    "local"\n');

    // 2. Discard reloads external content via readScriptFile
    mockSaveScriptFile.mockRejectedValueOnce(
      new Error("EXTERNAL_CONFLICT:디스크의 'script.rpy' 파일이 외부에서 변경되었습니다."),
    );
    mockReadScriptFile.mockResolvedValueOnce({
      rel_path: "script.rpy",
      content: 'label start:\r\n    "external"\r\n',
      blocks: [],
      encoding_warning: null,
      has_bom: true,
      line_ending: "crlf",
      content_hash: "ext-hash",
    });
    setConfirmTestHandler(() => "discard");
    const reloadOk = await useEditorStore.getState().saveActiveFile();
    expect(reloadOk).toBe(false);
    expect(useEditorStore.getState().content).toBe('label start:\r\n    "external"\r\n');
    expect(useEditorStore.getState().fileDiskHash).toBe("ext-hash");
    expect(useEditorStore.getState().fileHasBom).toBe(true);
    expect(useEditorStore.getState().dirty).toBe(false);

    // 3. Overwrite retries with force: true and clears dirty
    useEditorStore.setState({
      content: 'label start:\n    "forced"\n',
      dirty: true,
    });
    mockSaveScriptFile
      .mockRejectedValueOnce(
        new Error("EXTERNAL_CONFLICT:디스크의 'script.rpy' 파일이 외부에서 변경되었습니다."),
      )
      .mockResolvedValueOnce({
        rel_path: "script.rpy",
        content: 'label start:\r\n    "forced"\r\n',
        blocks: [],
        encoding_warning: null,
        has_bom: true,
        line_ending: "crlf",
        content_hash: "new-hash",
      });
    setConfirmTestHandler(() => "save");
    const forceOk = await useEditorStore.getState().saveActiveFile();
    expect(forceOk).toBe(true);
    expect(mockSaveScriptFile).toHaveBeenLastCalledWith(
      "/p1",
      "script.rpy",
      'label start:\n    "forced"\n',
      expect.objectContaining({ force: true, expectedHash: null }),
    );
    expect(useEditorStore.getState().dirty).toBe(false);
    expect(useEditorStore.getState().fileDiskHash).toBe("new-hash");
  });

  it("ignores undo and redo outside editor/gui workspaces (F-09)", () => {
    useEditorStore.setState({
      activeFile: "script.rpy",
      content: "v2",
      savedContent: "v1",
      dirty: true,
      undoStack: [
        { content: "v1", cursorLine: 1, cursorCol: 1, selectionAnchor: 0, selectionHead: 0 },
      ],
      redoStack: [
        { content: "v3", cursorLine: 1, cursorCol: 1, selectionAnchor: 0, selectionHead: 0 },
      ],
      activeWorkspace: "graph",
    });

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe("v2");
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().content).toBe("v2");

    useEditorStore.setState({ activeWorkspace: "learn" });
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe("v2");
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().content).toBe("v2");

    useEditorStore.setState({ activeWorkspace: "editor" });
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe("v1");
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().content).toBe("v2");
  });
});
