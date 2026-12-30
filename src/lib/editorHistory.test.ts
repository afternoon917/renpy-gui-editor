import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { firstDiffLine, lineColToOffset, useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";

vi.mock("../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../lib/api")>("../lib/api");
  const files = new Map<string, string>();
  return {
    ...actual,
    isTauri: () => false,
    saveScriptFile: async (_root: string, relPath: string, content: string) => {
      files.set(relPath, content);
      return {
        rel_path: relPath,
        content,
        blocks: await actual.parseScriptContent(content),
      };
    },
    openProject: async (root: string) => ({
      name: "Test",
      root_path: root,
      game_path: `${root}/game`,
      scripts: [],
      images: [],
      audio: [],
      characters: [],
      asset_folders: [],
    }),
    buildProjectGraph: async () => ({ nodes: [], edges: [], warnings: [] }),
    computeSceneState: async () => ({
      background: null,
      sprites: [],
      music: null,
      speaker: null,
      dialogue_text: null,
      active_label: "start",
      line: 2,
    }),
  };
});

describe("unified undo/redo and save announcements", () => {
  const orig = 'label start:\n    "Original"\n    return\n';
  const prevWindow = (globalThis as { window?: Window }).window;
  let pendingTimers: ReturnType<typeof setTimeout>[] = [];

  beforeEach(() => {
    pendingTimers = [];
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        setTimeout: ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
          const id = globalThis.setTimeout(fn, ms, ...args);
          pendingTimers.push(id);
          return id;
        }) as typeof globalThis.setTimeout,
        clearTimeout: (id?: ReturnType<typeof setTimeout>) => {
          if (id !== undefined) {
            pendingTimers = pendingTimers.filter((t) => t !== id);
            globalThis.clearTimeout(id);
          }
        },
      },
    });
    useEditorStore.setState({
      projectIndex: {
        name: "Test",
        root_path: "/mock",
        game_path: "/mock/game",
        scripts: [],
        images: [],
        audio: [],
        characters: [],
        asset_folders: [],
      },
      activeFile: "script.rpy",
      content: orig,
      savedContent: orig,
      allScriptContents: { "script.rpy": orig },
      blocks: [],
      dirty: false,
      undoStack: [],
      redoStack: [],
      cursorLine: 2,
      selectedBlockIndex: null,
      activeWorkspace: "editor",
      statusMessage: null,
    });
    useUiOverlayStore.setState({ announcement: "" });
  });

  afterEach(() => {
    for (const id of pendingTimers) {
      globalThis.clearTimeout(id);
    }
    pendingTimers = [];
    if (prevWindow === undefined) {
      delete (globalThis as { window?: Window }).window;
    } else {
      Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
    }
  });

  it("coalesces rapid code typing, keeps block edits distinct, and round-trips undo/redo across save", async () => {
    // Block edit A
    const okA = await useEditorStore.getState().applyEdit(
      { op: "replace", start_line: 2, end_line: 2, replacement: '    "A"' },
      2,
    );
    expect(okA).toBe(true);
    const contentA = useEditorStore.getState().content;

    // Block edit B
    const okB = await useEditorStore.getState().applyEdit(
      { op: "replace", start_line: 2, end_line: 2, replacement: '    "B"' },
      2,
    );
    expect(okB).toBe(true);
    const contentB = useEditorStore.getState().content;

    // Rapid code typing burst C (should coalesce into a single undo entry)
    useEditorStore.getState().setContentFromEditor('label start:\n    "C"\n    return\n');
    useEditorStore.getState().setContentFromEditor('label start:\n    "C1"\n    return\n');
    useEditorStore.getState().setContentFromEditor('label start:\n    "C12"\n    return\n');
    const contentC = useEditorStore.getState().content;
    expect(useEditorStore.getState().undoStack).toHaveLength(3);

    // Save in browser mode marks clean and updates both status + sr-only announcement
    await useEditorStore.getState().saveActiveFile();
    expect(useEditorStore.getState().dirty).toBe(false);
    expect(useEditorStore.getState().statusMessage).toBe("임시 저장됨 (브라우저 세션): script.rpy");
    await new Promise((r) => globalThis.setTimeout(r, 25));
    expect(useUiOverlayStore.getState().announcement).toBe("임시 저장됨 (브라우저 세션): script.rpy");

    // Undo x 3: C12 -> B -> A -> Orig
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(contentB);
    expect(useEditorStore.getState().dirty).toBe(true);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(contentA);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(orig);

    // Redo x 3: Orig -> A -> B -> C12 (clean again because savedContent === C12)
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().content).toBe(contentA);

    useEditorStore.getState().redo();
    expect(useEditorStore.getState().content).toBe(contentB);

    useEditorStore.getState().redo();
    expect(useEditorStore.getState().content).toBe(contentC);
    expect(useEditorStore.getState().dirty).toBe(false);
  });

  it("separates edits across different lines within 500ms and preserves undo on same-file label jump", async () => {
    const base = 'label start:\n    "A"\n    "B"\n    return\n';
    useEditorStore.setState({
      content: base,
      savedContent: base,
      undoStack: [],
      redoStack: [],
      cursorLine: 2,
      cursorCol: 6,
      dirty: false,
    });

    // Edit line 2 ("A" -> "X")
    const line2Edit = 'label start:\n    "X"\n    "B"\n    return\n';
    useEditorStore.getState().setContentFromEditor(line2Edit);
    expect(useEditorStore.getState().undoStack).toHaveLength(1);

    // Edit line 3 ("B" -> "Y") immediately (<500ms) -> MUST NOT coalesce
    useEditorStore.setState({ cursorLine: 3, cursorCol: 6 });
    const line3Edit = 'label start:\n    "X"\n    "Y"\n    return\n';
    useEditorStore.getState().setContentFromEditor(line3Edit);
    expect(useEditorStore.getState().undoStack).toHaveLength(2);

    // Save then jump inside same file (PDF 4-1) -> MUST preserve undoStack
    await useEditorStore.getState().saveActiveFile();
    expect(useEditorStore.getState().dirty).toBe(false);
    const jumped = await useEditorStore.getState().openFile("script.rpy", 4);
    expect(jumped).toBe(true);
    expect(useEditorStore.getState().undoStack).toHaveLength(2);
    expect(useEditorStore.getState().cursorLine).toBe(4);

    // Undo restores line 3 edit & caret
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(line2Edit);
    expect(useEditorStore.getState().cursorLine).toBe(3);
    expect(useEditorStore.getState().selectionRestore).not.toBeNull();

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(base);
    expect(useEditorStore.getState().cursorLine).toBe(2);
  });

  it("coalesces IME composing bursts and keeps paste/selection-replace edits separate", () => {
    const base = 'label start:\n    ""\n';
    useEditorStore.setState({
      content: base,
      savedContent: base,
      undoStack: [],
      redoStack: [],
      cursorLine: 2,
      cursorCol: 6,
    });

    const step1 = 'label start:\n    "ㅎ"\n';
    useEditorStore.getState().setContentFromEditor(step1, {
      from: 18, to: 18, insertedLen: 1, deletedLen: 0, kind: "type", composing: true, selectionAnchor: 19, selectionHead: 19,
    });
    const step2 = 'label start:\n    "하"\n';
    useEditorStore.getState().setContentFromEditor(step2, {
      from: 18, to: 19, insertedLen: 1, deletedLen: 1, kind: "type", composing: true, selectionAnchor: 19, selectionHead: 19,
    });
    const step3 = 'label start:\n    "한"\n';
    useEditorStore.getState().setContentFromEditor(step3, {
      from: 18, to: 19, insertedLen: 1, deletedLen: 1, kind: "type", composing: false, selectionAnchor: 19, selectionHead: 19,
    });
    expect(useEditorStore.getState().undoStack).toHaveLength(1);

    // Selection replace (deletedLen > 0 && insertedLen > 0) / paste ("other") must create separate step
    const step4 = 'label start:\n    "안녕"\n';
    useEditorStore.getState().setContentFromEditor(step4, {
      from: 18, to: 19, insertedLen: 2, deletedLen: 1, kind: "other", composing: false, selectionAnchor: 20, selectionHead: 20,
    });
    expect(useEditorStore.getState().undoStack).toHaveLength(2);
  });

  it("separates IME edits across different lines even 100ms apart or after 3s (EDIT-01b/01c/01x)", () => {
    const base = 'label start:\n    "첫째"\n    "둘째"\n    "셋째"\n';
    useEditorStore.setState({
      content: base,
      savedContent: base,
      undoStack: [],
      redoStack: [],
      cursorLine: 2,
      cursorCol: 6,
    });

    // Line 2 Hangul IME edit
    const l2a = 'label start:\n    "ㅎ"\n    "둘째"\n    "셋째"\n';
    useEditorStore.getState().setContentFromEditor(l2a, {
      from: 18, to: 20, insertedLen: 1, deletedLen: 2, kind: "type", composing: true, selectionAnchor: 19, selectionHead: 19,
    });
    const l2b = 'label start:\n    "하"\n    "둘째"\n    "셋째"\n';
    useEditorStore.getState().setContentFromEditor(l2b, {
      from: 18, to: 19, insertedLen: 1, deletedLen: 1, kind: "type", composing: true, selectionAnchor: 19, selectionHead: 19,
    });
    useEditorStore.getState().markCompositionEnd();

    // Line 3 Hangul IME edit immediately (simulating 100ms later without non-composing gap)
    useEditorStore.setState({ cursorLine: 3, cursorCol: 6 });
    const l3a = 'label start:\n    "하"\n    "ㅂ"\n    "셋째"\n';
    useEditorStore.getState().setContentFromEditor(l3a, {
      from: 27, to: 29, insertedLen: 1, deletedLen: 2, kind: "type", composing: true, selectionAnchor: 28, selectionHead: 28,
    });
    const l3b = 'label start:\n    "하"\n    "봄"\n    "셋째"\n';
    useEditorStore.getState().setContentFromEditor(l3b, {
      from: 27, to: 28, insertedLen: 1, deletedLen: 1, kind: "type", composing: true, selectionAnchor: 28, selectionHead: 28,
    });
    useEditorStore.getState().markCompositionEnd();

    // Even if line 4 arrives with composition STILL true and no compositionend, different line must split
    useEditorStore.setState({ cursorLine: 4, cursorCol: 6 });
    const l4a = 'label start:\n    "하"\n    "봄"\n    "ㄴ"\n';
    useEditorStore.getState().setContentFromEditor(l4a, {
      from: 36, to: 38, insertedLen: 1, deletedLen: 2, kind: "type", composing: true, selectionAnchor: 37, selectionHead: 37,
    });
    expect(useEditorStore.getState().undoStack).toHaveLength(3);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(l3b);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(l2b);
  });

  it("coalesces contiguous multi-syllable Hangul word into a single Undo entry (EDIT-02b)", () => {
    const base = 'label start:\n    ""\n';
    useEditorStore.setState({
      content: base,
      savedContent: base,
      undoStack: [],
      redoStack: [],
      cursorLine: 2,
      cursorCol: 6,
    });

    // Syllable 1: ㅇ -> 아 -> 안
    useEditorStore.getState().setContentFromEditor('label start:\n    "ㅇ"\n', {
      from: 18, to: 18, insertedLen: 1, deletedLen: 0, kind: "type", composing: true, selectionAnchor: 19, selectionHead: 19,
    });
    useEditorStore.getState().setContentFromEditor('label start:\n    "아"\n', {
      from: 18, to: 19, insertedLen: 1, deletedLen: 1, kind: "type", composing: true, selectionAnchor: 19, selectionHead: 19,
    });
    useEditorStore.getState().setContentFromEditor('label start:\n    "안"\n', {
      from: 18, to: 19, insertedLen: 1, deletedLen: 1, kind: "type", composing: true, selectionAnchor: 19, selectionHead: 19,
    });
    useEditorStore.getState().markCompositionEnd();

    // Syllable 2: ㄴ -> 녀 -> 녕 (immediately contiguous at offset 19)
    useEditorStore.getState().setContentFromEditor('label start:\n    "안ㄴ"\n', {
      from: 19, to: 19, insertedLen: 1, deletedLen: 0, kind: "type", composing: true, selectionAnchor: 20, selectionHead: 20,
    });
    useEditorStore.getState().setContentFromEditor('label start:\n    "안녀"\n', {
      from: 19, to: 20, insertedLen: 1, deletedLen: 1, kind: "type", composing: true, selectionAnchor: 20, selectionHead: 20,
    });
    useEditorStore.getState().setContentFromEditor('label start:\n    "안녕"\n', {
      from: 19, to: 20, insertedLen: 1, deletedLen: 1, kind: "type", composing: true, selectionAnchor: 20, selectionHead: 20,
    });
    useEditorStore.getState().markCompositionEnd();

    expect(useEditorStore.getState().undoStack).toHaveLength(1);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().content).toBe(base);
  });

  it("computes LF-normalized offsets and single-line diffs on CRLF buffers", () => {
    const crlfA = 'label start:\r\n    "hi"\r\n    return\r\n';
    const crlfB = 'label start:\r\n    "yo"\r\n    return\r\n';
    expect(lineColToOffset(crlfA, 3, 5)).toBe("label start:\n    \"hi\"\n    ".length);
    expect(firstDiffLine(crlfA, crlfB)).toEqual({ line: 2, singleLineOnly: true });
  });
});
