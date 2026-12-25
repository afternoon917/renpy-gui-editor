import { create } from "zustand";
import * as api from "../lib/api";
import type {
  BlockEditPatch,
  EditorSettings,
  FlowGraph,
  LogEntry,
  ProjectIndex,
  SceneState,
  ScriptBlock,
} from "../lib/types";

export type WorkspaceTab = "editor" | "graph" | "learn";
export type EditorMode = "split" | "blocks" | "code";
export type SidebarTab = "files" | "images" | "audio" | "characters";

const CHECKLIST_KEY = "renpy-studio-learn-checklist-v1";

function loadChecklist(): string[] {
  try {
    const raw = localStorage.getItem(CHECKLIST_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [];
}

interface EditorState {
  projectIndex: ProjectIndex | null;
  activeFile: string | null;
  content: string;
  blocks: ScriptBlock[];
  dirty: boolean;
  undoStack: string[];
  redoStack: string[];
  cursorLine: number;
  jumpRequest: { line: number; token: number } | null;
  selectedBlockIndex: number | null;
  sceneState: SceneState | null;
  graph: FlowGraph | null;

  activeWorkspace: WorkspaceTab;
  editorMode: EditorMode;
  sidebarTab: SidebarTab;
  consoleOpen: boolean;
  settingsOpen: boolean;
  statusMessage: string | null;

  settings: EditorSettings;
  running: boolean;
  logs: LogEntry[];
  nextLogId: number;
  completedChecklistIds: string[];

  init: () => Promise<void>;
  openProjectPath: (path: string) => Promise<void>;
  openSample: () => Promise<void>;
  openFile: (relPath: string, jumpLine?: number) => Promise<void>;
  setContentFromEditor: (next: string) => void;
  applyEdit: (patch: BlockEditPatch, focusLine?: number) => Promise<void>;
  saveActiveFile: () => Promise<void>;
  undo: () => void;
  redo: () => void;
  setCursorLine: (line: number, fromCodeEditor?: boolean) => void;
  selectBlock: (idx: number) => void;
  refreshScene: () => Promise<void>;
  refreshGraph: () => Promise<void>;
  refreshProjectIndex: () => Promise<void>;

  setWorkspace: (tab: WorkspaceTab) => void;
  setEditorMode: (mode: EditorMode) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setConsoleOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setStatus: (msg: string | null) => void;

  updateSettings: (s: EditorSettings) => Promise<void>;
  toggleRustAccel: () => Promise<void>;
  pushLog: (stream: "stdout" | "stderr" | "system", line: string) => void;
  clearLogs: () => void;
  runGame: () => Promise<void>;
  lintGame: () => Promise<void>;
  stopGame: () => Promise<void>;
  toggleChecklistItem: (id: string) => void;
  insertSnippetAndFocus: (snippet: string) => Promise<void>;
}

let parseTimer: number | null = null;
let sceneTimer: number | null = null;

export const useEditorStore = create<EditorState>((set, get) => ({
  projectIndex: null,
  activeFile: null,
  content: "",
  blocks: [],
  dirty: false,
  undoStack: [],
  redoStack: [],
  cursorLine: 1,
  jumpRequest: null,
  selectedBlockIndex: null,
  sceneState: null,
  graph: null,

  activeWorkspace: "editor",
  editorMode: "split",
  sidebarTab: "files",
  consoleOpen: false,
  settingsOpen: false,
  statusMessage: null,

  settings: {
    engine_mode: "rust_loader",
    rust_loader_dir: "",
    python_exe: "",
    sdk_exe_path: "",
    rust_accel_enabled: true,
    rpyc_prefetch_enabled: true,
  },
  running: false,
  logs: [],
  nextLogId: 1,
  completedChecklistIds: loadChecklist(),

  init: async () => {
    const settings = await api.getSettings();
    set({ settings });
    await api.subscribeRunnerEvents(
      (stream, line) => get().pushLog(stream, line),
      () => set({ running: false }),
    );
    await get().openSample();
  },

  openProjectPath: async (path: string) => {
    try {
      const idx = await api.openProject(path);
      set({ projectIndex: idx, graph: null, statusMessage: `프로젝트 열림: ${idx.name}` });
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        await get().openFile(preferred.rel_path);
      }
      await get().refreshGraph();
    } catch (e) {
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: `열기 실패: ${String(e)}` });
    }
  },

  openSample: async () => {
    try {
      const idx = await api.openSampleProject();
      set({ projectIndex: idx, statusMessage: `샘플 프로젝트 로드됨: ${idx.name}` });
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        const file = await api.readScriptFile(idx.root_path, preferred.rel_path);
        const firstDialogue = file.blocks.find((b) => b.kind.type === "dialogue" && b.kind.speaker !== null);
        const initialLine = firstDialogue?.start_line ?? 1;
        set({
          activeFile: file.rel_path,
          content: file.content,
          blocks: file.blocks,
          dirty: false,
          undoStack: [],
          redoStack: [],
          cursorLine: initialLine,
          selectedBlockIndex: firstDialogue ? file.blocks.indexOf(firstDialogue) : 0,
        });
        await get().refreshScene();
      }
      await get().refreshGraph();
    } catch (e) {
      get().pushLog("stderr", String(e));
      set({ statusMessage: `샘플 로드 실패: ${String(e)}` });
    }
  },

  openFile: async (relPath: string, jumpLine?: number) => {
    const idx = get().projectIndex;
    if (!idx) return;
    const file = await api.readScriptFile(idx.root_path, relPath);
    const targetLine = jumpLine ?? 1;
    const matchIdx = file.blocks.findIndex((b) => targetLine >= b.start_line && targetLine <= b.end_line);
    set((s) => ({
      activeFile: file.rel_path,
      content: file.content,
      blocks: file.blocks,
      dirty: false,
      undoStack: [],
      redoStack: [],
      cursorLine: targetLine,
      selectedBlockIndex: matchIdx >= 0 ? matchIdx : null,
      jumpRequest: jumpLine ? { line: targetLine, token: (s.jumpRequest?.token ?? 0) + 1 } : s.jumpRequest,
      activeWorkspace: "editor",
    }));
    await get().refreshScene();
  },

  setContentFromEditor: (next: string) => {
    const prev = get().content;
    if (next === prev) return;
    set((s) => ({
      content: next,
      dirty: true,
      undoStack: [...s.undoStack.slice(-49), prev],
      redoStack: [],
    }));
    if (parseTimer) window.clearTimeout(parseTimer);
    parseTimer = window.setTimeout(async () => {
      const blocks = await api.parseScriptContent(get().content);
      const line = get().cursorLine;
      const sel = blocks.findIndex((b) => line >= b.start_line && line <= b.end_line);
      set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null });
      await get().refreshScene();
    }, 120);
  },

  applyEdit: async (patch: BlockEditPatch, focusLine?: number) => {
    const { projectIndex, activeFile, content } = get();
    if (!projectIndex || !activeFile) return;
    try {
      const updated = await api.applyBlockEdit(activeFile, content, patch);
      const nextLine = focusLine ?? get().cursorLine;
      const sel = updated.blocks.findIndex((b) => nextLine >= b.start_line && nextLine <= b.end_line);
      set((s) => ({
        content: updated.content,
        blocks: updated.blocks,
        dirty: true,
        undoStack: [...s.undoStack.slice(-49), content],
        redoStack: [],
        cursorLine: nextLine,
        selectedBlockIndex: sel >= 0 ? sel : null,
        jumpRequest: { line: nextLine, token: (s.jumpRequest?.token ?? 0) + 1 },
        statusMessage: "스크립트에 반영됨 (저장하려면 Ctrl+S)",
      }));
      await get().refreshScene();
      if (get().activeWorkspace === "graph") await get().refreshGraph();
    } catch (e) {
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: `수정 실패: ${String(e)}` });
    }
  },

  saveActiveFile: async () => {
    const { projectIndex, activeFile, content } = get();
    if (!projectIndex || !activeFile) return;
    try {
      const saved = await api.saveScriptFile(projectIndex.root_path, activeFile, content);
      set({ blocks: saved.blocks, dirty: false, statusMessage: `저장 완료: ${activeFile}` });
      await get().refreshProjectIndex();
      await get().refreshGraph();
    } catch (e) {
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: `저장 실패: ${String(e)}` });
    }
  },

  undo: () => {
    const { undoStack, content } = get();
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    set((s) => ({
      content: prev,
      dirty: true,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...s.redoStack.slice(-49), content],
    }));
    void api.parseScriptContent(prev).then((blocks) => {
      set({ blocks });
      void get().refreshScene();
    });
  },

  redo: () => {
    const { redoStack, content } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set((s) => ({
      content: next,
      dirty: true,
      undoStack: [...s.undoStack.slice(-49), content],
      redoStack: redoStack.slice(0, -1),
    }));
    void api.parseScriptContent(next).then((blocks) => {
      set({ blocks });
      void get().refreshScene();
    });
  },

  setCursorLine: (line: number, fromCodeEditor = false) => {
    if (line === get().cursorLine && fromCodeEditor) return;
    const blocks = get().blocks;
    const sel = blocks.findIndex((b) => line >= b.start_line && line <= b.end_line);
    set((s) => ({
      cursorLine: line,
      selectedBlockIndex: sel >= 0 ? sel : s.selectedBlockIndex,
      jumpRequest: fromCodeEditor ? s.jumpRequest : { line, token: (s.jumpRequest?.token ?? 0) + 1 },
    }));
    if (sceneTimer) window.clearTimeout(sceneTimer);
    sceneTimer = window.setTimeout(() => {
      void get().refreshScene();
    }, 60);
  },

  selectBlock: (idx: number) => {
    const b = get().blocks[idx];
    if (!b) return;
    set((s) => ({
      selectedBlockIndex: idx,
      cursorLine: b.start_line,
      jumpRequest: { line: b.start_line, token: (s.jumpRequest?.token ?? 0) + 1 },
    }));
    void get().refreshScene();
  },

  refreshScene: async () => {
    const { projectIndex, content, cursorLine } = get();
    if (!projectIndex) return;
    const scene = await api.computeSceneState(projectIndex.root_path, content, cursorLine);
    set({ sceneState: scene });
  },

  refreshGraph: async () => {
    const idx = get().projectIndex;
    if (!idx) return;
    const graph = await api.buildProjectGraph(idx.root_path);
    set({ graph });
  },

  refreshProjectIndex: async () => {
    const idx = get().projectIndex;
    if (!idx) return;
    const nextIdx = await api.openProject(idx.root_path);
    set({ projectIndex: nextIdx });
  },

  setWorkspace: (tab) => {
    set({ activeWorkspace: tab });
    if (tab === "graph") void get().refreshGraph();
  },
  setEditorMode: (mode) => set({ editorMode: mode }),
  setSidebarTab: (tab) => set({ sidebarTab: tab }),
  setConsoleOpen: (open) => set({ consoleOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setStatus: (msg) => set({ statusMessage: msg }),

  updateSettings: async (s) => {
    const saved = await api.saveSettings(s);
    set({ settings: saved, statusMessage: "설정이 저장되었습니다." });
  },

  toggleRustAccel: async () => {
    const next = { ...get().settings, rust_accel_enabled: !get().settings.rust_accel_enabled };
    const saved = await api.saveSettings(next);
    set({
      settings: saved,
      statusMessage: saved.rust_accel_enabled
        ? "Rust 가속 활성화 (RENPY_RUST_DISABLE=0)"
        : "순정 모드로 전환 (RENPY_RUST_DISABLE=1)",
    });
  },

  pushLog: (stream, line) =>
    set((s) => ({
      logs: [...s.logs.slice(-499), { id: s.nextLogId, stream, line }],
      nextLogId: s.nextLogId + 1,
    })),

  clearLogs: () => set({ logs: [] }),

  runGame: async () => {
    const { projectIndex, settings, dirty } = get();
    if (!projectIndex) return;
    if (dirty) await get().saveActiveFile();
    set({ consoleOpen: true, running: true });
    try {
      await api.runRenpyProject(projectIndex.root_path, settings.rust_accel_enabled);
    } catch (e) {
      set({ running: false });
      get().pushLog("stderr", String(e));
    }
  },

  lintGame: async () => {
    const { projectIndex, dirty } = get();
    if (!projectIndex) return;
    if (dirty) await get().saveActiveFile();
    set({ consoleOpen: true, running: true });
    try {
      await api.lintRenpyProject(projectIndex.root_path);
    } catch (e) {
      set({ running: false });
      get().pushLog("stderr", String(e));
    }
  },

  stopGame: async () => {
    await api.stopRenpyProject();
    set({ running: false });
  },

  toggleChecklistItem: (id: string) =>
    set((s) => {
      const exists = s.completedChecklistIds.includes(id);
      const next = exists
        ? s.completedChecklistIds.filter((x) => x !== id)
        : [...s.completedChecklistIds, id];
      try {
        localStorage.setItem(CHECKLIST_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { completedChecklistIds: next };
    }),

  insertSnippetAndFocus: async (snippet: string) => {
    const { cursorLine, content } = get();
    const totalLines = content.split("\n").length;
    const afterLine = Math.min(Math.max(1, cursorLine), totalLines);
    await get().applyEdit({ op: "insert_after", after_line: afterLine, text: snippet }, afterLine + 1);
    set({ activeWorkspace: "editor", statusMessage: "학습 예시 코드가 현재 줄 아래에 삽입되었습니다." });
  },
}));
