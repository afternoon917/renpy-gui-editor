import {clearCurrentRecovery,initBench,leaveDraft,remapMovedAssetDraft,saveDraft,syncGui,useBench} from "./workbench";
import { create } from "zustand";
import * as api from "../lib/api";
import { confirmUnsaved } from "../lib/confirmDialog";
import {
  type ArrivalSignal,
  type BlockEditSignal,
  computeBlockEditRange,
  type SidebarArrivalSignal,
} from "../lib/blockMotion";
import { applyUiTheme } from "../lib/themeEngine";
import {
  getThemeFamilyId,
  getThemeMeta,
  loadSavedThemeId,
  loadSavedThemeMode,
  resolveThemeId,
  saveThemeMode,
  type ThemeColorMode,
  type ThemeFamilyId,
  type UiThemeId,
} from "../lib/themes";
import type { TimelineFilter, TimelineScope } from "../lib/timeline";
import { extractCharactersFromFiles } from "../lib/renpyParser";
import {
  compileGuiDefines, exportThemePackJson,
  compileGuiStylesRpy,
  getGuiPreset,
  hydrateGuiSpecFromRpy,
  parseGuiCss,
  serializeGuiCss,
} from "../lib/guiDesign";
import { renderAllGuiSkinPngs } from "../lib/guiSkinRenderer";
import type {
  BlockEditPatch,
  CharacterDef,
  CssDiagnostic,
  EditorSettings,
  ExportArtifactEntry,
  ExportDoneEvent,
  ExportGameRequest,
  ExportModalTab,
  FlowGraph,
  GuiThemeSpec,
  ImageAsset,
  LogEntry,
  ManagedProjectInfo,
  NewProjectOptions,
  ProjectIndex,
  RuntimeCapabilities,
  SceneState,
  ScriptBlock,
} from "../lib/types";

import { useLayoutStore } from "./layoutStore";
import { useUiOverlayStore } from "./uiOverlayStore";

export type WorkspaceTab = "editor" | "graph" | "gui" | "learn";
export type EditorMode = "split" | "blocks" | "code";
export type SidebarTab = "files" | "images" | "audio" | "characters";
export type SettingsTab = "theme" | "layout" | "engine";
export type SidebarActionKind = "new-script" | "new-translation" | "import-image" | "import-audio";

export interface HistoryEntry {
  content: string;
  cursorLine: number;
  cursorCol: number;
  selectionAnchor?: number;
  selectionHead?: number;
}

export interface CodeEditMeta {
  from: number;
  to: number;
  insertedLen: number;
  deletedLen: number;
  kind: "type" | "delete" | "other";
  composing: boolean;
  selectionAnchor: number;
  selectionHead: number;
}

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

type GuiSnapshot = Pick<EditorState, "activeGuiDesign" | "activeGuiCss" | "guiCssDiagnostics" | "guiDesignDirty">;

function guiSnapshot({activeGuiDesign, activeGuiCss, guiCssDiagnostics, guiDesignDirty}: EditorState): GuiSnapshot {
  return {activeGuiDesign, activeGuiCss, guiCssDiagnostics, guiDesignDirty};
}

interface EditorState {
  guiPast: GuiSnapshot[];
  guiFuture: GuiSnapshot[];
  projectIndex: ProjectIndex | null;
  allScriptContents: Record<string, string>;
  activeFile: string | null;
  content: string;
  savedContent: string;
  blocks: ScriptBlock[];
  encodingWarning: string | null;
  fileHasBom: boolean;
  fileLineEnding: "lf" | "crlf";
  fileDiskHash: string | null;
  dirty: boolean;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  cursorLine: number;
  cursorCol: number;
  jumpRequest: { line: number; token: number } | null;
  lastBlockEdit: BlockEditSignal | null;
  arrival: ArrivalSignal | null;
  sidebarArrival: SidebarArrivalSignal | null;
  selectionRestore: { anchor: number; head: number; token: number } | null;
  selectedBlockIndex: number | null;
  sceneState: SceneState | null;
  graph: FlowGraph | null;

  activeWorkspace: WorkspaceTab;
  editorMode: EditorMode;
  sidebarTab: SidebarTab;
  sidebarActionRequest: { kind: SidebarActionKind; token: number } | null;
  selectedCharacterVar: string | null;
  consoleOpen: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  newProjectOpen: boolean;
  projectHubOpen: boolean;
  managedProjects: ManagedProjectInfo[];
  runtimeCaps: RuntimeCapabilities;
  exportModalOpen: boolean;
  exportModalTab: ExportModalTab;
  uiTheme: UiThemeId;
  themeMode: ThemeColorMode;
  lightboxImage: ImageAsset | null;
  timelineScope: TimelineScope;
  timelineFilter: TimelineFilter;
  autoPlaying: boolean;
  statusMessage: string | null;
  statusSeq: number;

  settings: EditorSettings;
  running: boolean;
  exportRunning: boolean;
  exportArtifacts: ExportArtifactEntry[];
  exportLastResult: ExportDoneEvent | null;
  logs: LogEntry[];
  nextLogId: number;
  completedChecklistIds: string[];

  activeGuiDesign: GuiThemeSpec | null;
  activeGuiCss: string;
  guiCssDiagnostics: CssDiagnostic[];
  guiPreviewSyncEnabled: boolean;
  guiHasBackup: boolean;
  guiDesignDirty: boolean;
  projectFonts: string[];

  init: () => Promise<void>;
  openProjectPath: (path: string) => Promise<boolean>;
  openSample: (force?: boolean) => Promise<boolean>;
  openFile: (
    relPath: string,
    jumpLine?: number,
    force?: boolean,
    options?: { arrival?: boolean },
  ) => Promise<boolean>;
  createNewProject: (options: NewProjectOptions, useSdkGenerateGui: boolean) => Promise<boolean>;
  refreshManagedProjects: () => Promise<void>;
  importProjectZip: (file: File) => Promise<boolean>;
  deleteManagedProject: (rootPath: string) => Promise<boolean>;
  createNewScript: (relPath: string, initialContent: string) => Promise<boolean>;
  importAssetCopies: (kind: "image" | "audio", dir: string, files: File[]) => Promise<string[]>;
  importProjectAssets: (kind: "image" | "audio", targetSubdir: string, browserFiles?: File[]) => Promise<number>;
  createAssetFolder: (relFolder: string) => Promise<string | null>;
  moveAssetFile: (kind: "image" | "audio", fromRel: string, targetFolder: string) => Promise<string | null>;
  updateCharacterDef: (
    orig: CharacterDef,
    next: { display_name: string; color: string | null; image_tag: string | null },
  ) => Promise<boolean>;
  setContentFromEditor: (next: string, meta?: CodeEditMeta) => void;
  markCompositionEnd: () => void;
  applyEdit: (
    patch: BlockEditPatch,
    focusLine?: number,
    opts?: { arrivalTone?: "default" | "subtle" },
  ) => Promise<boolean>;
  emitJumpArrival: (file: string, line: number) => void;
  saveWorkspace: () => Promise<void>;
  exportDesign: () => Promise<void>;
  saveActiveFile: () => Promise<boolean>;
  undo: () => void;
  redo: () => void;
  setCursorLine: (line: number, fromCodeEditor?: boolean) => void;
  setCursorPos: (line: number, col: number, fromCodeEditor?: boolean) => void;
  selectBlock: (idx: number) => void;
  refreshScene: () => Promise<void>;
  refreshGraph: () => Promise<void>;
  refreshProjectIndex: () => Promise<void>;
  preloadAllScripts: (idx: ProjectIndex, loadSeq?: number) => Promise<void>;

  setWorkspace: (tab: WorkspaceTab) => void;
  setEditorMode: (mode: EditorMode) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  triggerSidebarAction: (kind: SidebarActionKind) => void;
  clearSidebarAction: () => void;
  setSelectedCharacterVar: (varName: string | null) => void;
  setConsoleOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  openSettings: (tab?: SettingsTab) => void;
  setNewProjectOpen: (open: boolean) => void;
  setProjectHubOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setExportModalTab: (tab: ExportModalTab) => void;
  openExportModal: (tab?: ExportModalTab) => void;
  setUiTheme: (theme: UiThemeId) => void;
  setThemeFamily: (family: ThemeFamilyId) => void;
  setThemeMode: (mode: ThemeColorMode) => void;
  syncSystemTheme: (systemDark: boolean) => void;
  toggleLightDark: () => void;
  openImageLightbox: (img: ImageAsset) => void;
  closeImageLightbox: () => void;
  setTimelineScope: (scope: TimelineScope) => void;
  setTimelineFilter: (filter: TimelineFilter) => void;
  setAutoPlaying: (playing: boolean) => void;
  setStatus: (msg: string | null) => void;

  updateSettings: (s: EditorSettings) => Promise<void>;
  toggleRustAccel: () => Promise<void>;
  pushLog: (stream: "stdout" | "stderr" | "system", line: string) => void;
  clearLogs: () => void;
  runGame: () => Promise<void>;
  lintGame: () => Promise<void>;
  startExportBuild: (req: ExportGameRequest, autoSave: boolean) => Promise<boolean>;
  clearExportResult: () => void;
  reloadConfigFilesIfOpen: () => Promise<void>;
  stopGame: () => Promise<void>;
  toggleChecklistItem: (id: string) => void;
  insertSnippetAndFocus: (snippet: string) => Promise<void>;

  loadProjectGuiDesign: (loadSeq?: number) => Promise<void>;
  setActiveGuiDesign: (spec: GuiThemeSpec, cssOverride?: string, continuing?: boolean) => void;
  setActiveGuiCss: (css: string) => void;
  toggleGuiPreviewSync: () => void;
  applyActiveGuiDesign: (opts: {
    patchGuiRpy: boolean;
    writePngAssets: boolean;
    writeStylesRpy: boolean;
  }) => Promise<boolean>;
  restoreGuiBackup: () => Promise<boolean>;
  importGuiFont: (sourcePath?: string) => Promise<string | null>;
  importGuiFontFile: (file: File) => Promise<string | null>;
}

let parseTimer: number | null = null;
let sceneTimer: number | null = null;
let parseSeq = 0;
let sceneSeq = 0;
let openFileSeq = 0;
let projectLoadSeq = 0;
let graphSeq = 0;
let guiLoadSeq = 0;
let saveSeq = 0;
let activeSavePromise: Promise<boolean> | null = null;
let saveQueued = false;
let launchingGame = false;
let initDone = false;
let runnerUnlisten: (() => void) | null = null;
let exportUnlisten: (() => void) | null = null;
let lastGuiCssEditAt = 0;
let nextBlockEditToken = 0;
let nextArrivalToken = 0;
let nextSidebarArrivalToken = 0;

interface EditBurstState {
  at: number;
  kind: "type" | "delete" | "other";
  from: number;
  endPos: number;
  line: number;
  composing: boolean;
  inCompositionSession: boolean;
  compositionEndedAt: number | null;
  hasMeta: boolean;
}
let lastEditBurst: EditBurstState | null = null;
const UNDO_COALESCE_MS = 500;
const IME_SESSION_COALESCE_MS = 5000;

function cancelEditorTimers() {
  if (parseTimer !== null) {
    window.clearTimeout(parseTimer);
    parseTimer = null;
  }
  if (sceneTimer !== null) {
    window.clearTimeout(sceneTimer);
    sceneTimer = null;
  }
  parseSeq += 1;
  sceneSeq += 1;
}

function resetEditBurst() {
  lastEditBurst = null;
}

export function firstDiffLine(a: string, b: string): { line: number; singleLineOnly: boolean } {
  const aLines = a.split(/\r\n|\r|\n/);
  const bLines = b.split(/\r\n|\r|\n/);
  if (aLines.length !== bLines.length) return { line: -1, singleLineOnly: false };
  let diffIdx = -1;
  for (let i = 0; i < aLines.length; i++) {
    if (aLines[i] !== bLines[i]) {
      if (diffIdx >= 0) return { line: -1, singleLineOnly: false };
      diffIdx = i + 1;
    }
  }
  return { line: diffIdx, singleLineOnly: diffIdx >= 1 };
}

export function lineColToOffset(text: string, line: number, col: number): number {
  const lines = text.split(/\r\n|\r|\n/);
  const safeLine = Math.max(1, Math.min(line, lines.length));
  let offset = 0;
  for (let i = 0; i < safeLine - 1; i++) {
    offset += lines[i].length + 1;
  }
  return offset + Math.max(0, Math.min(col - 1, lines[safeLine - 1].length));
}

function normalizeLf(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function projectResetFields(idx: ProjectIndex, statusMessage: string): Partial<EditorState> {
  return {
    projectIndex: idx,
    activeFile: null,
    dirty: false,
    content: "",
    savedContent: "",
    blocks: [],
    encodingWarning: null,
    fileHasBom: false,
    fileLineEnding: "lf",
    fileDiskHash: null,
    undoStack: [],
    redoStack: [],
    allScriptContents: {},
    selectedBlockIndex: null,
    sceneState: null,
    graph: null,
    selectedCharacterVar: null,
    selectionRestore: null,
    lastBlockEdit: null,
    arrival: null,
    sidebarArrival: null,
    activeWorkspace: "editor",
    autoPlaying: false,
    exportArtifacts: [],
    exportLastResult: null,
    statusMessage,
  };
}

export const useEditorStore = create<EditorState>((rawSet, get) => {
  const set = ((partial: unknown, replace?: boolean) => {
    if (replace) {
      rawSet(partial as EditorState, true);
      return;
    }
    rawSet((state) => {
      const next =
        typeof partial === "function"
          ? (partial as (s: EditorState) => Partial<EditorState> | EditorState)(state)
          : (partial as Partial<EditorState>);
      if (
        next &&
        typeof next === "object" &&
        "statusMessage" in next &&
        typeof next.statusMessage === "string"
      ) {
        return { ...next, statusSeq: state.statusSeq + 1 };
      }
      return next;
    });
  }) as typeof rawSet;

  return {
  projectIndex: null,
  allScriptContents: {},
  activeFile: null,
  content: "",
  savedContent: "",
  blocks: [],
  encodingWarning: null,
  fileHasBom: false,
  fileLineEnding: "lf",
  fileDiskHash: null,
  dirty: false,
  undoStack: [],
  redoStack: [],
  cursorLine: 1,
  cursorCol: 1,
  jumpRequest: null,
  lastBlockEdit: null,
  arrival: null,
  sidebarArrival: null,
  selectionRestore: null,
  selectedBlockIndex: null,
  sceneState: null,
  graph: null,

  activeWorkspace: "editor",
  editorMode: "split",
  sidebarTab: "files",
  sidebarActionRequest: null,
  selectedCharacterVar: null,
  consoleOpen: false,
  settingsOpen: false,
  settingsTab: "theme",
  newProjectOpen: false,
  projectHubOpen: false,
  managedProjects: [],
  runtimeCaps: {
    platform: api.isTauri() ? "desktop" : "web",
    is_mobile: false,
    can_run_renpy: api.isTauri(),
    can_pick_directory: api.isTauri(),
    can_open_explorer: api.isTauri(),
    projects_dir: null,
  },
  exportModalOpen: false,
  exportModalTab: "sdk",
  uiTheme: loadSavedThemeId(),
  themeMode: loadSavedThemeMode(),
  lightboxImage: null,
  timelineScope: "file",
  timelineFilter: "all",
  autoPlaying: false,
  statusMessage: null,
  statusSeq: 0,

  settings: {
    engine_mode: "rust_loader",
    rust_loader_dir: "",
    python_exe: "",
    sdk_exe_path: "",
    rust_accel_enabled: true,
    rpyc_prefetch_enabled: true,
  },
  running: false,
  exportRunning: false,
  exportArtifacts: [],
  exportLastResult: null,
  logs: [],
  nextLogId: 1,
  completedChecklistIds: loadChecklist(),

  activeGuiDesign: null,
  activeGuiCss: "",
  guiCssDiagnostics: [],
  guiPreviewSyncEnabled: true,
  guiHasBackup: false,
  guiDesignDirty: false, guiPast: [], guiFuture: [],
  projectFonts: [],

  init: async () => {
    if (initDone) return;
    initDone = true;
    try {
      const [settings, runtimeCaps] = await Promise.all([
        api.getSettings(),
        api.getRuntimeCapabilities(),
      ]);
      set({ settings, runtimeCaps });
      if (runtimeCaps.is_mobile) {
        useLayoutStore.getState().applyDefaultPresetIfUnset("tablet-16x10");
        useLayoutStore.getState().applyDefaultAssetPresetIfUnset("asset-tablet");
      }
      runnerUnlisten?.();
      exportUnlisten?.();
      const runnerUnsubs = await api.subscribeRunnerEvents(
        (stream, line) => get().pushLog(stream, line),
        () => set({ running: false }),
      );
      runnerUnlisten = () => {
        for (const fn of runnerUnsubs) fn();
      };
      exportUnlisten = await api.subscribeExportDone((ev) => {
        set({
          running: false,
          exportRunning: false,
          exportArtifacts: ev.artifacts,
          exportLastResult: ev,
          statusMessage: ev.message,
        });
      });
      await get().openSample(true);
      void get().refreshManagedProjects();
    } catch (e) {
      initDone = false;
      get().pushLog("stderr", String(e));
      set({ statusMessage: `초기화 실패: ${String(e)}` });
    }
  },

  preloadAllScripts: async (idx: ProjectIndex, loadSeq = projectLoadSeq) => {
    const contents: Record<string, string> = {};
    for (const sc of idx.scripts) {
      if (loadSeq !== projectLoadSeq || get().projectIndex?.root_path !== idx.root_path) return;
      if (sc.rel_path.startsWith("tl/")) continue;
      try {
        const f = await api.readScriptFile(idx.root_path, sc.rel_path);
        if (loadSeq !== projectLoadSeq || get().projectIndex?.root_path !== idx.root_path) return;
        contents[sc.rel_path] = f.content;
      } catch {
        // skip unreadable scripts
      }
    }
    if (loadSeq !== projectLoadSeq || get().projectIndex?.root_path !== idx.root_path) return;
    set((s) => ({
      allScriptContents: {
        ...contents,
        ...s.allScriptContents,
        ...(s.activeFile ? { [s.activeFile]: s.content } : {}),
      },
    }));
  },

  openProjectPath: async (path: string) => {
    if (get().dirty) {
      const choice = await confirmUnsaved({
        title: "저장하지 않은 스크립트",
        message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 다른 프로젝트를 열까요?`,
        saveLabel: "저장 후 계속",
        discardLabel: "버리기",
        cancelLabel: "취소",
      });
      if (choice === "cancel") return false;
      if (choice === "save" && !(await get().saveActiveFile())) return false;
    }
    if (!await leaveDraft()) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.openProject(path);
      if (seq !== projectLoadSeq) return false;
      set(projectResetFields(idx, `프로젝트 열림: ${idx.name}`));
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        await get().openFile(preferred.rel_path, 1, true);
        if (seq !== projectLoadSeq) return false;
      }
      void get().preloadAllScripts(idx, seq);
      await get().loadProjectGuiDesign(seq);
      if (seq !== projectLoadSeq) return false;
      await get().refreshGraph();
      return true;
    } catch (e) {
      if (seq !== projectLoadSeq) return false;
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: `열기 실패: ${String(e)}` });
      return false;
    }
  },

  openSample: async (force = false) => {
    if (!force && get().dirty) {
      const choice = await confirmUnsaved({
        title: "저장하지 않은 스크립트",
        message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 예제를 열까요?`,
        saveLabel: "저장 후 계속",
        discardLabel: "버리기",
        cancelLabel: "취소",
      });
      if (choice === "cancel") return false;
      if (choice === "save" && !(await get().saveActiveFile())) return false;
    }
    if (!force && !await leaveDraft()) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.openSampleProject();
      if (seq !== projectLoadSeq) return false;
      set(projectResetFields(idx, `공식 예제 로드됨: ${idx.name}`));
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        const file = await api.readScriptFile(idx.root_path, preferred.rel_path);
        if (seq !== projectLoadSeq) return false;
        // Land on first visible character scene (e.g. `show sylvie green normal` / Sylvie speaking)
        const firstShow = file.blocks.find((b) => b.kind.type === "show");
        const firstDialogueAfterShow = file.blocks.find(
          (b) => firstShow && b.start_line > firstShow.start_line && b.kind.type === "dialogue",
        );
        const initialLine = firstDialogueAfterShow?.start_line ?? firstShow?.start_line ?? 1;
        const selIdx = file.blocks.findIndex((b) => b.start_line === initialLine);
        set((s) => ({
          activeFile: file.rel_path,
          content: file.content,
          savedContent: file.content,
          blocks: file.blocks,
          encodingWarning: file.encoding_warning ?? null,
          fileHasBom: Boolean(file.has_bom),
          fileLineEnding: file.line_ending === "crlf" ? "crlf" : api.detectLineEnding(file.content),
          fileDiskHash: file.content_hash ?? null,
          allScriptContents: { ...s.allScriptContents, [file.rel_path]: file.content },
          dirty: false,
          undoStack: [],
          redoStack: [],
          cursorLine: initialLine,
          cursorCol: 1,
          jumpRequest: { line: initialLine, token: (s.jumpRequest?.token ?? 0) + 1 },
          selectedBlockIndex: selIdx >= 0 ? selIdx : 0,
        }));
        await get().refreshScene();
        if (seq !== projectLoadSeq) return false;
      }
      void get().preloadAllScripts(idx, seq);
      await get().loadProjectGuiDesign(seq);
      if (seq !== projectLoadSeq) return false;
      await get().refreshGraph();
      return true;
    } catch (e) {
      if (seq !== projectLoadSeq) return false;
      get().pushLog("stderr", String(e));
      set({ statusMessage: `예제 로드 실패: ${String(e)}` });
      return false;
    }
  },

  openFile: async (
    relPath: string,
    jumpLine?: number,
    force = false,
    options?: { arrival?: boolean },
  ) => {
    const idx = get().projectIndex;
    if (!idx) return false;
    // Same-file jump preserves undo/redo stack (PDF 4-1)
    if (!force && get().activeFile === relPath) {
      set({ activeWorkspace: "editor", autoPlaying: false });
      if (jumpLine) {
        get().setCursorPos(jumpLine, 1, false);
        if (options?.arrival) {
          get().emitJumpArrival(relPath, jumpLine);
        }
      }
      return true;
    }
    let savedBeforeOpen = false;
    if (!force && get().dirty) {
      const choice = await confirmUnsaved({
        title: "저장하지 않은 스크립트",
        message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 ‘${relPath}’ 파일을 열까요?`,
        saveLabel: "저장 후 계속",
        discardLabel: "버리기",
        cancelLabel: "취소",
      });
      if (choice === "cancel") return false;
      if (choice === "save") {
        if (!(await get().saveActiveFile())) return false;
        savedBeforeOpen = true;
      }
    }
    const seq = ++openFileSeq;
    const root = idx.root_path;
    const prevActive = get().activeFile;
    const prevSaved = get().savedContent;
    const wasDirty = savedBeforeOpen ? false : get().dirty;
    try {
      const file = await api.readScriptFile(root, relPath);
      if (seq !== openFileSeq || get().projectIndex?.root_path !== root) return false;
      if (!force && !wasDirty && get().dirty) {
        const choice = await confirmUnsaved({
          title: "저장하지 않은 스크립트",
          message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 ‘${relPath}’ 파일을 열까요?`,
          saveLabel: "저장 후 계속",
          discardLabel: "버리기",
          cancelLabel: "취소",
        });
        if (choice === "cancel") return false;
        if (choice === "save" && !(await get().saveActiveFile())) return false;
      }
      cancelEditorTimers();
      resetEditBurst();
      const targetLine = jumpLine ?? 1;
      const matchIdx = file.blocks.findIndex((b) => targetLine >= b.start_line && targetLine <= b.end_line);
      const emitJump = Boolean(options?.arrival && jumpLine);
      set((s) => {
        const nextContents = { ...s.allScriptContents, [relPath]: file.content };
        if (prevActive && prevActive !== relPath && s.activeFile === prevActive) {
          nextContents[prevActive] = prevSaved;
        }
        return {
          activeFile: file.rel_path,
          content: file.content,
          savedContent: file.content,
          blocks: file.blocks,
          encodingWarning: file.encoding_warning ?? null,
          fileHasBom: Boolean(file.has_bom),
          fileLineEnding: file.line_ending === "crlf" ? "crlf" : api.detectLineEnding(file.content),
          fileDiskHash: file.content_hash ?? null,
          allScriptContents: nextContents,
          dirty: false,
          undoStack: [],
          redoStack: [],
          cursorLine: targetLine,
          cursorCol: 1,
          selectedBlockIndex: matchIdx >= 0 ? matchIdx : null,
          selectionRestore: null,
          jumpRequest: { line: targetLine, token: (s.jumpRequest?.token ?? 0) + 1 },
          ...(emitJump
            ? {
                arrival: {
                  token: ++nextArrivalToken,
                  source: "jump" as const,
                  tone: "default" as const,
                  file: file.rel_path,
                  from: targetLine,
                  to: targetLine,
                  at: Date.now(),
                },
              }
            : {}),
          activeWorkspace: "editor",
          autoPlaying: false,
          ...(file.encoding_warning ? { statusMessage: "읽기 전용 (비-UTF-8 인코딩 감지)" } : {}),
        };
      });
      await get().refreshScene();
      return true;
    } catch (e) {
      if (seq !== openFileSeq || get().projectIndex?.root_path !== root) return false;
      const msg = e instanceof Error ? e.message : String(e);
      get().pushLog("stderr", msg);
      set({ statusMessage: `파일 열기 실패: ${msg}` });
      return false;
    }
  },

  createNewProject: async (options: NewProjectOptions, useSdkGenerateGui: boolean) => {
    if (get().dirty) {
      const choice = await confirmUnsaved({
        title: "저장하지 않은 스크립트",
        message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 새 프로젝트를 생성할까요?`,
        saveLabel: "저장 후 계속",
        discardLabel: "버리기",
        cancelLabel: "취소",
      });
      if (choice === "cancel") return false;
      if (choice === "save" && !(await get().saveActiveFile())) return false;
    }
    if (!await leaveDraft()) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.createNewProject(options, useSdkGenerateGui);
      if (seq !== projectLoadSeq) return false;
      set(projectResetFields(idx, `새 프로젝트 생성됨: ${idx.name}`));
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        await get().openFile(preferred.rel_path, 1, true);
        if (seq !== projectLoadSeq) return false;
      }
      void get().preloadAllScripts(idx, seq);
      await get().loadProjectGuiDesign(seq);
      if (seq !== projectLoadSeq) return false;
      void get().refreshManagedProjects();
      await get().refreshGraph();
      return true;
    } catch (e) {
      if (seq !== projectLoadSeq) return false;
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `새 프로젝트 생성 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  refreshManagedProjects: async () => {
    try {
      const list = await api.listManagedProjects();
      set({ managedProjects: list });
    } catch {
      // keep existing list
    }
  },

  importProjectZip: async (file: File) => {
    if (get().dirty) {
      const choice = await confirmUnsaved({
        title: "저장하지 않은 스크립트",
        message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 ZIP 프로젝트를 가져올까요?`,
        saveLabel: "저장 후 계속",
        discardLabel: "버리기",
        cancelLabel: "취소",
      });
      if (choice === "cancel") return false;
      if (choice === "save" && !(await get().saveActiveFile())) return false;
    }
    if (!await leaveDraft()) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.importProjectZipFile(file);
      if (seq !== projectLoadSeq) return false;
      set(projectResetFields(idx, `ZIP 프로젝트 가져옴: ${idx.name}`));
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        await get().openFile(preferred.rel_path, 1, true);
        if (seq !== projectLoadSeq) return false;
      }
      void get().preloadAllScripts(idx, seq);
      await get().loadProjectGuiDesign(seq);
      if (seq !== projectLoadSeq) return false;
      void get().refreshManagedProjects();
      await get().refreshGraph();
      return true;
    } catch (e) {
      if (seq !== projectLoadSeq) return false;
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `ZIP 가져오기 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  deleteManagedProject: async (rootPath: string) => {
    const wasActive = get().projectIndex?.root_path === rootPath;
    try {
      if (wasActive) {
        cancelEditorTimers();
        resetEditBurst();
        await clearCurrentRecovery();
        set({ dirty: false });
      }
      await api.deleteManagedProject(rootPath);
      await get().refreshManagedProjects();
      if (wasActive) {
        await get().openSample(true);
      }
      set({ statusMessage: "내장 보관함에서 프로젝트를 삭제했습니다." });
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `프로젝트 삭제 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  createNewScript: async (relPath: string, initialContent: string) => {
    const idx = get().projectIndex;
    if (!idx) return false;
    if (get().dirty) {
      const choice = await confirmUnsaved({
        title: "저장하지 않은 스크립트",
        message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 새 파일을 생성할까요?`,
        saveLabel: "저장 후 계속",
        discardLabel: "버리기",
        cancelLabel: "취소",
      });
      if (choice === "cancel") return false;
      if (choice === "save" && !(await get().saveActiveFile())) return false;
    }
    try {
      const created = await api.createScriptFile(idx.root_path, relPath, initialContent);
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      const nextIdx = await api.openProject(idx.root_path);
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      set((s) => ({
        projectIndex: nextIdx,
        allScriptContents: { ...s.allScriptContents, [created.rel_path]: created.content },
        sidebarArrival: {
          token: ++nextSidebarArrivalToken,
          kind: "file",
          keys: [created.rel_path],
          at: Date.now(),
        },
        statusMessage: `새 파일 생성됨: ${created.rel_path}`,
      }));
      await get().openFile(created.rel_path, 1, true);
      await get().refreshGraph();
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `파일 생성 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  importAssetCopies: async (kind, targetSubdir, browserFiles) => {
    const idx = get().projectIndex;
    if (!idx) return [];
    const res = await api.importAssetFilesFromBlobs(idx.root_path, kind, targetSubdir, browserFiles);
    if (idx.root_path !== get().projectIndex?.root_path) throw new Error("프로젝트가 변경되었습니다.");
    set((s) => ({
      projectIndex: res.index,
      sidebarArrival:
        res.added.length > 0
          ? { token: ++nextSidebarArrivalToken, kind, keys: res.added, at: Date.now() }
          : s.sidebarArrival,
      statusMessage: `${kind === "image" ? "이미지" : "오디오"} ${res.added.length}개 추가됨 (${
        api.isTauri() ? targetSubdir || "game/" : "브라우저 미리보기 세션"
      })`,
    }));
    await get().refreshScene();
    return res.added;
  },

  importProjectAssets: async (kind: "image" | "audio", targetSubdir: string, browserFiles?: File[]) => {
    const idx = get().projectIndex;
    if (!idx) return 0;
    try {
      if (browserFiles && browserFiles.length > 0) {
        return (await get().importAssetCopies(kind, targetSubdir, browserFiles)).length;
      }
      if (api.isTauri() && get().runtimeCaps.can_pick_directory) {
        const picked = await api.pickAssetFiles(kind);
        if (picked.length === 0 || get().projectIndex?.root_path !== idx.root_path) return 0;
        const res = await api.importAssetFiles(idx.root_path, picked, targetSubdir);
        if (get().projectIndex?.root_path !== idx.root_path) return 0;
        set((s) => ({
          projectIndex: res.index,
          sidebarArrival:
            res.added.length > 0
              ? { token: ++nextSidebarArrivalToken, kind, keys: res.added, at: Date.now() }
              : s.sidebarArrival,
          statusMessage: `${kind === "image" ? "이미지" : "오디오"} ${res.added.length}개 추가됨 (${targetSubdir || "game/"})`,
        }));
        await get().refreshScene();
        return res.added.length;
      }
      return 0;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `에셋 추가 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return 0;
    }
  },

  createAssetFolder: async (relFolder: string) => {
    const idx = get().projectIndex;
    if (!idx) return null;
    try {
      const res = await api.createAssetFolder(idx.root_path, relFolder);
      if (get().projectIndex?.root_path !== idx.root_path) return null;
      set({
        projectIndex: res.index,
        sidebarArrival: {
          token: ++nextSidebarArrivalToken,
          kind: "folder",
          keys: [res.folder],
          at: Date.now(),
        },
        statusMessage: `폴더 생성됨: ${res.folder}`,
      });
      return res.folder;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `폴더 생성 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return null;
    }
  },

  moveAssetFile: async (kind: "image" | "audio", fromRel: string, targetFolder: string) => {
    const idx = get().projectIndex;
    if (!idx) return null;
    try {
      const res = await api.moveAssetFile(idx.root_path, fromRel, targetFolder);
      if (get().projectIndex?.root_path !== idx.root_path) return null;
      set((s) => ({
        projectIndex: res.index,
        sidebarArrival:
          res.from !== res.to
            ? { token: ++nextSidebarArrivalToken, kind, keys: [res.to], at: Date.now() }
            : s.sidebarArrival,
        statusMessage: res.from === res.to ? "같은 폴더입니다" : `이동됨: ${res.to}`,
      }));
      if (res.from !== res.to) {
        await remapMovedAssetDraft(kind, res.from, res.to);
        if (get().projectIndex?.root_path !== idx.root_path) return res.to;
        await get().refreshScene();
      }
      return res.to;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `파일 이동 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return null;
    }
  },

  updateCharacterDef: async (orig: CharacterDef, next) => {
    const { projectIndex, activeFile } = get();
    if (!projectIndex) return false;
    const makePatch = (startLine: number, endLine: number): BlockEditPatch => ({
      op: "replace_kind",
      start_line: startLine,
      end_line: endLine,
      indent: 0,
      kind: {
        type: "define_character",
        var_name: orig.var_name,
        display_name: next.display_name.trim() || orig.display_name,
        color: next.color?.trim() || null,
        image_tag: next.image_tag?.trim() || null,
      },
    });
    try {
      let updatedLine = orig.line;
      if (orig.file === activeFile) {
        const liveBlock = get().blocks.find(
          (b) => b.kind.type === "define_character" && b.kind.var_name === orig.var_name,
        );
        const start = liveBlock?.start_line ?? orig.line;
        const end = liveBlock?.end_line ?? orig.line;
        updatedLine = start;
        const ok = await get().applyEdit(makePatch(start, end), get().cursorLine);
        if (!ok) return false;
      } else {
        const filePayload = await api.readScriptFile(projectIndex.root_path, orig.file);
        if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
        if (filePayload.encoding_warning) {
          set({ statusMessage: `수정 불가 (읽기 전용): ${orig.file} — 비-UTF-8 인코딩` });
          return false;
        }
        const liveBlock = filePayload.blocks.find(
          (b) => b.kind.type === "define_character" && b.kind.var_name === orig.var_name,
        );
        const start = liveBlock?.start_line ?? orig.line;
        const end = liveBlock?.end_line ?? orig.line;
        updatedLine = start;
        const updated = await api.applyBlockEdit(orig.file, filePayload.content, makePatch(start, end));
        if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
        await api.saveScriptFile(projectIndex.root_path, orig.file, updated.content, {
          lineEnding: filePayload.line_ending,
          hasBom: filePayload.has_bom,
          expectedHash: filePayload.content_hash,
        });
        if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
        set((s) => ({
          allScriptContents: { ...s.allScriptContents, [orig.file]: updated.content },
        }));
      }
      const modifiedContent = get().allScriptContents[orig.file];
      const fileChars =
        typeof modifiedContent === "string"
          ? extractCharactersFromFiles({ [orig.file]: modifiedContent })
          : [];
      set((s) => {
        if (!s.projectIndex || s.projectIndex.root_path !== projectIndex.root_path) return {};
        const preserved = s.projectIndex.characters.filter((c) => c.file !== orig.file);
        const merged = [...preserved, ...fileChars].sort(
          (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
        );
        return {
          projectIndex: { ...s.projectIndex, characters: merged },
          statusMessage: `캐릭터 정의 업데이트됨: ${orig.var_name} (${orig.file}:L${updatedLine})`,
        };
      });
      await get().refreshScene();
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `캐릭터 정의 수정 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  markCompositionEnd: () => {
    if (lastEditBurst) {
      lastEditBurst.inCompositionSession = false;
      lastEditBurst.compositionEndedAt = Date.now();
    }
  },

  setContentFromEditor: (next: string, meta?: CodeEditMeta) => {
    if (get().encodingWarning) {
      set({ statusMessage: "읽기 전용: 비-UTF-8 인코딩 파일은 수정할 수 없습니다." });
      return;
    }
    const prev = get().content;
    const active = get().activeFile;
    if (next === prev) return;
    const now = Date.now();
    const lineDelta = Math.abs(next.length - prev.length);
    const prevLineCount = prev.split(/\r\n|\r|\n/).length;
    const nextLineCount = next.split(/\r\n|\r|\n/).length;
    const newlineChanged = prevLineCount !== nextLineCount;
    const diff = firstDiffLine(prev, next);
    const curLine = get().cursorLine;
    const curCol = get().cursorCol;
    const fallbackOff = lineColToOffset(prev, curLine, curCol);
    const prevEntry: HistoryEntry = {
      content: prev,
      cursorLine: curLine,
      cursorCol: curCol,
      selectionAnchor: meta ? meta.from : fallbackOff,
      selectionHead: meta ? meta.to : fallbackOff,
    };

    const hasHistory = get().undoStack.length > 0;
    const burst = lastEditBurst;
    const sameLine = Boolean(burst && diff.singleLineOnly && burst.line === diff.line);
    let coalesce = false;
    if (hasHistory && burst) {
      if (meta && burst.hasMeta && !newlineChanged && sameLine) {
        const withinSyllableSpan = meta.from >= burst.from && meta.from <= burst.endPos;
        const isCommitAfterEnd =
          !meta.composing &&
          burst.compositionEndedAt !== null &&
          now - burst.compositionEndedAt < 120 &&
          meta.deletedLen > 0 &&
          meta.insertedLen > 0 &&
          withinSyllableSpan;
        if (
          (burst.inCompositionSession && withinSyllableSpan && now - burst.at < IME_SESSION_COALESCE_MS) ||
          isCommitAfterEnd
        ) {
          coalesce = true;
        } else if (
          meta.composing &&
          !burst.inCompositionSession &&
          burst.kind === "type" &&
          meta.deletedLen === 0 &&
          meta.from === burst.endPos &&
          now - burst.at < UNDO_COALESCE_MS
        ) {
          coalesce = true;
        } else if (!meta.composing && !burst.inCompositionSession) {
          const isSingleKind =
            (meta.kind === "type" || meta.kind === "delete") &&
            !(meta.deletedLen > 0 && meta.insertedLen > 0);
          const contiguous =
            meta.kind === "type"
              ? meta.from === burst.endPos
              : meta.to === burst.endPos || meta.from === burst.endPos;
          coalesce =
            isSingleKind &&
            burst.kind === meta.kind &&
            now - burst.at < UNDO_COALESCE_MS &&
            lineDelta <= 12 &&
            contiguous;
        }
      } else if (!meta) {
        coalesce =
          diff.singleLineOnly &&
          !burst.hasMeta &&
          burst.line === diff.line &&
          now - burst.at < UNDO_COALESCE_MS &&
          !newlineChanged &&
          lineDelta <= 12;
      }
    }

    lastEditBurst = {
      at: now,
      kind: meta?.composing ? "type" : (meta?.kind ?? "other"),
      from: meta ? meta.from : 0,
      endPos: meta ? meta.from + meta.insertedLen : 0,
      line: diff.singleLineOnly ? diff.line : curLine,
      composing: Boolean(meta?.composing),
      inCompositionSession: Boolean(meta?.composing),
      compositionEndedAt: null,
      hasMeta: Boolean(meta),
    };

    set((s) => ({
      content: next,
      allScriptContents: active ? { ...s.allScriptContents, [active]: next } : s.allScriptContents,
      dirty: normalizeLf(next) !== normalizeLf(s.savedContent),
      undoStack: coalesce ? s.undoStack : [...s.undoStack.slice(-49), prevEntry],
      redoStack: [],
      selectionRestore: null,
    }));

    if (parseTimer) window.clearTimeout(parseTimer);
    const seq = ++parseSeq;
    const snapRoot = get().projectIndex?.root_path;
    const snapFile = active;
    const snapContent = next;
    parseTimer = window.setTimeout(async () => {
      parseTimer = null;
      try {
        const blocks = await api.parseScriptContent(snapContent);
        if (
          seq !== parseSeq ||
          get().projectIndex?.root_path !== snapRoot ||
          get().activeFile !== snapFile ||
          get().content !== snapContent
        ) {
          return;
        }
        const line = get().cursorLine;
        const sel = blocks.findIndex((b) => line >= b.start_line && line <= b.end_line);
        set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null });
        await get().refreshScene();
      } catch (e) {
        if (seq === parseSeq) get().pushLog("stderr", String(e));
      }
    }, 120);
  },

  applyEdit: async (
    patch: BlockEditPatch,
    focusLine?: number,
    opts?: { arrivalTone?: "default" | "subtle" },
  ) => {
    const { projectIndex, activeFile, content, encodingWarning } = get();
    if (!projectIndex || !activeFile) return false;
    if (encodingWarning) {
      const msg = "읽기 전용: 비-UTF-8 인코딩 파일은 수정할 수 없습니다.";
      set({ statusMessage: msg });
      useUiOverlayStore.getState().announce(msg);
      return false;
    }
    try {
      const updated = await api.applyBlockEdit(activeFile, content, patch);
      if (get().content !== content || get().activeFile !== activeFile || get().projectIndex?.root_path !== projectIndex.root_path) return false;
      cancelEditorTimers();
      resetEditBurst();
      const curLine = get().cursorLine;
      const curCol = get().cursorCol;
      const curOff = lineColToOffset(content, curLine, curCol);
      const prevEntry: HistoryEntry = {
        content,
        cursorLine: curLine,
        cursorCol: curCol,
        selectionAnchor: curOff,
        selectionHead: curOff,
      };
      const nextLine = focusLine ?? curLine;
      const sel = updated.blocks.findIndex((b) => nextLine >= b.start_line && nextLine <= b.end_line);
      const now = Date.now();
      const editRange = computeBlockEditRange(content, updated.content, patch);
      set((s) => ({
        content: updated.content,
        blocks: updated.blocks,
        allScriptContents: { ...s.allScriptContents, [activeFile]: updated.content },
        dirty: normalizeLf(updated.content) !== normalizeLf(s.savedContent),
        undoStack: [...s.undoStack.slice(-49), prevEntry],
        redoStack: [],
        cursorLine: nextLine,
        cursorCol: 1,
        selectedBlockIndex: sel >= 0 ? sel : null,
        selectionRestore: null,
        jumpRequest: { line: nextLine, token: (s.jumpRequest?.token ?? 0) + 1 },
        lastBlockEdit: {
          token: ++nextBlockEditToken,
          file: activeFile,
          at: now,
          op: patch.op,
          removed: editRange.removed,
          added: editRange.added,
          moved: editRange.moved,
        },
        ...(editRange.arrivalRange
          ? {
              arrival: {
                token: ++nextArrivalToken,
                source: "edit" as const,
                tone: opts?.arrivalTone ?? "default",
                file: activeFile,
                from: editRange.arrivalRange[0],
                to: editRange.arrivalRange[1],
                at: now,
              },
            }
          : {}),
        statusMessage: "스크립트에 반영됨 (저장하려면 Ctrl+S)",
      }));
      const report = (error: unknown) => get().pushLog("stderr", String(error));
      await get().refreshScene().catch(report);
      if (get().activeWorkspace === "graph") await get().refreshGraph().catch(report);
      return true;
    } catch (e) {
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: `수정 실패: ${String(e)}` });
      return false;
    }
  },

  emitJumpArrival: (file: string, line: number) => {
    const safeLine = Math.max(1, line);
    set({
      arrival: {
        token: ++nextArrivalToken,
        source: "jump",
        tone: "default",
        file,
        from: safeLine,
        to: safeLine,
        at: Date.now(),
      },
    });
  },

  saveWorkspace: async () => {
    if (get().activeWorkspace === "gui") {
      await saveDraft();
      return;
    }
    await get().saveActiveFile();
  },
  exportDesign: async () => {
    const { activeWorkspace, activeGuiDesign, activeGuiCss } = get();
    if (activeWorkspace === "gui" && activeGuiDesign) {
      const blob = new Blob([exportThemePackJson(activeGuiDesign, activeGuiCss)], { type: "application/json" });
      try {
        if (await api.downloadBlobOrSave(blob, activeGuiDesign.presetId + ".renpy-gui.json", "화면 디자인", ["json"])) {
          set({ statusMessage: "디자인을 JSON 파일로 내보냈습니다." });
        }
      } catch (err) {
        set({ statusMessage: "디자인 내보내기 실패 " + String(err) });
      }
      return;
    }
    await get().saveActiveFile();
  },

  saveActiveFile: async () => {
    if (get().encodingWarning) {
      const msg = "읽기 전용: 비-UTF-8 인코딩 파일은 저장이 잠겨 있습니다. UTF-8로 변환 후 다시 열어 주세요.";
      set({ statusMessage: msg });
      useUiOverlayStore.getState().announce(msg);
      return false;
    }
    if (activeSavePromise) {
      saveQueued = true;
      return activeSavePromise;
    }
    const runSaveOnce = async (): Promise<boolean> => {
      const { projectIndex, activeFile, content, fileHasBom, fileLineEnding, fileDiskHash } = get();
      if (!projectIndex || !activeFile) return false;
      const seq = ++saveSeq;
      const root = projectIndex.root_path;
      resetEditBurst();
      const commitSavedState = (saved: Awaited<ReturnType<typeof api.saveScriptFile>>) => {
        const editedDuringSave = normalizeLf(get().content) !== normalizeLf(content);
        const msg = editedDuringSave
          ? `저장 후 추가 수정됨: ${activeFile}`
          : !api.isTauri()
            ? `임시 저장됨 (브라우저 세션): ${activeFile}`
            : `저장 완료: ${activeFile}`;
        set((s) => ({
          blocks: normalizeLf(s.content) === normalizeLf(content) ? saved.blocks : s.blocks,
          savedContent: content,
          fileHasBom: saved.has_bom ?? fileHasBom,
          fileLineEnding: saved.line_ending === "crlf" ? "crlf" : saved.line_ending === "lf" ? "lf" : fileLineEnding,
          fileDiskHash: saved.content_hash ?? s.fileDiskHash,
          allScriptContents: { ...s.allScriptContents, [activeFile]: s.content },
          dirty: normalizeLf(s.content) !== normalizeLf(content),
          statusMessage: msg,
        }));
        useUiOverlayStore.getState().announce(msg);
      };
      let savedOk = false;
      try {
        const saved = await api.saveScriptFile(root, activeFile, content, {
          lineEnding: fileLineEnding,
          hasBom: fileHasBom,
          expectedHash: fileDiskHash,
          force: false,
        });
        if (seq !== saveSeq || get().activeFile !== activeFile || get().projectIndex?.root_path !== root) {
          return false;
        }
        commitSavedState(saved);
        savedOk = true;
      } catch (e) {
        if (api.isExternalConflictError(e)) {
          const choice = await confirmUnsaved({
            title: "외부 파일 변경 감지",
            message: `‘${activeFile}’ 파일이 외부 편집기에서 변경되었습니다.\n현재 편집 내용으로 덮어쓸까요, 아니면 디스크의 최신 내용을 다시 불러올까요?`,
            saveLabel: "덮어쓰기",
            discardLabel: "다시 불러오기",
            cancelLabel: "취소",
            danger: true,
          });
          if (seq !== saveSeq || get().activeFile !== activeFile || get().projectIndex?.root_path !== root) {
            return false;
          }
          if (choice === "save") {
            try {
              const forced = await api.saveScriptFile(root, activeFile, content, {
                lineEnding: fileLineEnding,
                hasBom: fileHasBom,
                expectedHash: null,
                force: true,
              });
              if (seq !== saveSeq || get().activeFile !== activeFile || get().projectIndex?.root_path !== root) {
                return false;
              }
              commitSavedState(forced);
              savedOk = true;
            } catch (forceErr) {
              const errMsg = `저장 실패: ${String(forceErr)}`;
              get().pushLog("stderr", String(forceErr));
              set({ consoleOpen: true, statusMessage: errMsg });
              useUiOverlayStore.getState().announce(errMsg);
              return false;
            }
          } else if (choice === "discard") {
            await get().openFile(activeFile, get().cursorLine, true);
            const msg = "외부 변경 내용을 다시 불러왔습니다";
            set({ statusMessage: msg });
            useUiOverlayStore.getState().announce(msg);
            return false;
          } else {
            const msg = "저장을 취소했습니다 (외부 변경 감지)";
            set({ statusMessage: msg });
            useUiOverlayStore.getState().announce(msg);
            return false;
          }
        } else {
          const errMsg = `저장 실패: ${String(e)}`;
          get().pushLog("stderr", String(e));
          set({ consoleOpen: true, statusMessage: errMsg });
          useUiOverlayStore.getState().announce(errMsg);
          return false;
        }
      }
      if (savedOk) {
        try {
          await get().refreshProjectIndex();
          await get().refreshGraph();
        } catch (refreshErr) {
          get().pushLog("stderr", `저장 후 인덱스 갱신 실패: ${String(refreshErr)}`);
        }
      }
      return savedOk;
    };

    activeSavePromise = (async () => {
      try {
        let ok = await runSaveOnce();
        while (saveQueued) {
          saveQueued = false;
          if (get().dirty) {
            ok = (await runSaveOnce()) && ok;
          }
        }
        return ok;
      } finally {
        activeSavePromise = null;
        saveQueued = false;
      }
    })();
    return activeSavePromise;
  },

  undo: () => {
    const ws = get().activeWorkspace;
    if (ws !== "editor" && ws !== "gui") return;
    if (ws === "gui") {
      if (useBench.getState().current?.data.kind !== "gui") {
        useBench.getState().mediaHistory?.undo();
        return;
      }
      if (!useBench.getState().editing) return;
      const state = get();
      const entry = state.guiPast.at(-1);
      if (entry) {
        set({
          ...entry,
          guiPast: state.guiPast.slice(0, -1),
          guiFuture: [...state.guiFuture.slice(-29), guiSnapshot(state)],
        });
        syncGui();
      }
      return;
    }
    const { undoStack, content, activeFile, projectIndex, cursorLine, cursorCol } = get();
    if (undoStack.length === 0) return;
    cancelEditorTimers();
    resetEditBurst();
    const target = undoStack[undoStack.length - 1];
    const root = projectIndex?.root_path;
    const curOff = lineColToOffset(content, cursorLine, cursorCol);
    const currentEntry: HistoryEntry = {
      content,
      cursorLine,
      cursorCol,
      selectionAnchor: curOff,
      selectionHead: curOff,
    };
    const targetFallback = lineColToOffset(target.content, target.cursorLine, target.cursorCol);
    set((s) => ({
      content: target.content,
      allScriptContents: activeFile ? { ...s.allScriptContents, [activeFile]: target.content } : s.allScriptContents,
      dirty: normalizeLf(target.content) !== normalizeLf(s.savedContent),
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack.slice(-49), currentEntry],
      cursorLine: target.cursorLine,
      cursorCol: target.cursorCol,
      arrival: null,
      lastBlockEdit: null,
      selectionRestore: {
        anchor: target.selectionAnchor ?? targetFallback,
        head: target.selectionHead ?? targetFallback,
        token: (s.selectionRestore?.token ?? 0) + 1,
      },
    }));
    const parseTarget = target.content;
    void api.parseScriptContent(parseTarget)
      .then((blocks) => {
        if (
          get().content !== parseTarget ||
          get().activeFile !== activeFile ||
          get().projectIndex?.root_path !== root
        ) {
          return;
        }
        const line = get().cursorLine;
        const sel = blocks.findIndex((b) => line >= b.start_line && line <= b.end_line);
        set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null });
        void get().refreshScene();
      })
      .catch((err) => get().pushLog("stderr", String(err)));
  },

  redo: () => {
    const ws = get().activeWorkspace;
    if (ws !== "editor" && ws !== "gui") return;
    if (ws === "gui") {
      if (useBench.getState().current?.data.kind !== "gui") {
        useBench.getState().mediaHistory?.redo();
        return;
      }
      if (!useBench.getState().editing) return;
      const state = get();
      const entry = state.guiFuture.at(-1);
      if (entry) {
        set({
          ...entry,
          guiFuture: state.guiFuture.slice(0, -1),
          guiPast: [...state.guiPast.slice(-29), guiSnapshot(state)],
        });
        syncGui();
      }
      return;
    }
    const { redoStack, content, activeFile, projectIndex, cursorLine, cursorCol } = get();
    if (redoStack.length === 0) return;
    cancelEditorTimers();
    resetEditBurst();
    const target = redoStack[redoStack.length - 1];
    const root = projectIndex?.root_path;
    const curOff = lineColToOffset(content, cursorLine, cursorCol);
    const currentEntry: HistoryEntry = {
      content,
      cursorLine,
      cursorCol,
      selectionAnchor: curOff,
      selectionHead: curOff,
    };
    const targetFallback = lineColToOffset(target.content, target.cursorLine, target.cursorCol);
    set((s) => ({
      content: target.content,
      allScriptContents: activeFile ? { ...s.allScriptContents, [activeFile]: target.content } : s.allScriptContents,
      dirty: normalizeLf(target.content) !== normalizeLf(s.savedContent),
      undoStack: [...s.undoStack.slice(-49), currentEntry],
      redoStack: s.redoStack.slice(0, -1),
      cursorLine: target.cursorLine,
      cursorCol: target.cursorCol,
      arrival: null,
      lastBlockEdit: null,
      selectionRestore: {
        anchor: target.selectionAnchor ?? targetFallback,
        head: target.selectionHead ?? targetFallback,
        token: (s.selectionRestore?.token ?? 0) + 1,
      },
    }));
    const parseTarget = target.content;
    void api.parseScriptContent(parseTarget)
      .then((blocks) => {
        if (
          get().content !== parseTarget ||
          get().activeFile !== activeFile ||
          get().projectIndex?.root_path !== root
        ) {
          return;
        }
        const line = get().cursorLine;
        const sel = blocks.findIndex((b) => line >= b.start_line && line <= b.end_line);
        set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null });
        void get().refreshScene();
      })
      .catch((err) => get().pushLog("stderr", String(err)));
  },

  setCursorLine: (line: number, fromCodeEditor = false) => {
    get().setCursorPos(line, get().cursorCol, fromCodeEditor);
  },

  setCursorPos: (line: number, col: number, fromCodeEditor = false) => {
    const safeLine = Math.max(1, line);
    const safeCol = Math.max(1, col);
    if (safeLine === get().cursorLine && safeCol === get().cursorCol && fromCodeEditor) return;
    const blocks = get().blocks;
    const sel = blocks.findIndex((b) => safeLine >= b.start_line && safeLine <= b.end_line);
    set((s) => ({
      cursorLine: safeLine,
      cursorCol: safeCol,
      selectedBlockIndex: sel >= 0 ? sel : s.selectedBlockIndex,
      jumpRequest: fromCodeEditor ? s.jumpRequest : { line: safeLine, token: (s.jumpRequest?.token ?? 0) + 1 },
    }));
    if (sceneTimer) window.clearTimeout(sceneTimer);
    sceneTimer = window.setTimeout(() => {
      sceneTimer = null;
      void get().refreshScene();
    }, 50);
  },

  selectBlock: (idx: number) => {
    const b = get().blocks[idx];
    if (!b) return;
    if (sceneTimer) {
      window.clearTimeout(sceneTimer);
      sceneTimer = null;
    }
    set((s) => ({
      selectedBlockIndex: idx,
      cursorLine: b.start_line,
      cursorCol: 1,
      jumpRequest: { line: b.start_line, token: (s.jumpRequest?.token ?? 0) + 1 },
      autoPlaying: false,
    }));
    void get().refreshScene();
  },

  refreshScene: async () => {
    const { projectIndex, content, cursorLine } = get();
    if (!projectIndex) return;
    const seq = ++sceneSeq;
    const root = projectIndex.root_path;
    const scene = await api.computeSceneState(root, content, cursorLine);
    if (
      seq !== sceneSeq ||
      get().projectIndex?.root_path !== root ||
      get().content !== content ||
      get().cursorLine !== cursorLine
    ) {
      return;
    }
    set({ sceneState: scene });
  },

  refreshGraph: async () => {
    const idx = get().projectIndex;
    if (!idx) return;
    const seq = ++graphSeq;
    const root = idx.root_path;
    const graph = await api.buildProjectGraph(root);
    if (seq !== graphSeq || get().projectIndex?.root_path !== root) return;
    set({ graph });
  },

  refreshProjectIndex: async () => {
    const idx = get().projectIndex;
    if (!idx) return;
    const root = idx.root_path;
    const nextIdx = await api.openProject(root);
    if (get().projectIndex?.root_path !== root) return;
    set({ projectIndex: nextIdx });
  },

  setWorkspace: (tab) => {
    set({ activeWorkspace: tab, autoPlaying: false });
    if (tab === "graph") void get().refreshGraph();
  },
  setEditorMode: (mode) => set({ editorMode: mode }),
  setSidebarTab: (tab) => set({ sidebarTab: tab }),
  triggerSidebarAction: (kind) => {
    const tab: SidebarTab =
      kind === "import-image" ? "images" : kind === "import-audio" ? "audio" : "files";
    set((s) => ({
      activeWorkspace: "editor",
      sidebarTab: tab,
      sidebarActionRequest: { kind, token: (s.sidebarActionRequest?.token ?? 0) + 1 },
    }));
  },
  clearSidebarAction: () => set({ sidebarActionRequest: null }),
  setSelectedCharacterVar: (varName) => set({ selectedCharacterVar: varName }),
  setConsoleOpen: (open) => {
    set({ consoleOpen: open });
    const ls = useLayoutStore.getState();
    if (open) ls.ensurePaneVisible("console");
    else ls.closePane("console");
  },
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  openSettings: (tab = "theme") => set({ settingsTab: tab, settingsOpen: true }),
  setNewProjectOpen: (open) => set({ newProjectOpen: open }),
  setProjectHubOpen: (open) => set({ projectHubOpen: open }),
  setExportModalOpen: (open) => set({ exportModalOpen: open }),
  setExportModalTab: (tab) => set({ exportModalTab: tab }),
  openExportModal: (tab) =>
    set({
      exportModalTab: tab ?? (get().runtimeCaps.can_run_renpy ? "sdk" : "zip"),
      exportModalOpen: true,
    }),
  setUiTheme: (theme) => {
    applyUiTheme(theme);
    const meta = getThemeMeta(theme);
    const mode: ThemeColorMode =
      meta.family === "primer" || meta.family === "spectrum"
        ? meta.isDark
          ? "dark"
          : "light"
        : get().themeMode;
    saveThemeMode(mode);
    set({ uiTheme: theme, themeMode: mode, statusMessage: `테마 변경됨: ${meta.name}` });
  },
  setThemeFamily: (family) => {
    const mode = get().themeMode;
    const next = resolveThemeId(family, mode);
    applyUiTheme(next);
    const meta = getThemeMeta(next);
    set({ uiTheme: next, statusMessage: `테마 변경됨: ${meta.name}` });
  },
  setThemeMode: (mode) => {
    saveThemeMode(mode);
    const family = getThemeFamilyId(get().uiTheme);
    const next = resolveThemeId(family, mode);
    applyUiTheme(next);
    const label = mode === "system" ? "시스템 설정" : mode === "dark" ? "다크" : "라이트";
    set({ themeMode: mode, uiTheme: next, statusMessage: `화면 모드: ${label}` });
  },
  syncSystemTheme: (systemDark) => {
    if (get().themeMode !== "system") return;
    const family = getThemeFamilyId(get().uiTheme);
    const next = resolveThemeId(family, "system", systemDark);
    if (next !== get().uiTheme) {
      applyUiTheme(next);
      set({ uiTheme: next });
    }
  },
  toggleLightDark: () => {
    const cur = get().uiTheme;
    const family = getThemeFamilyId(cur);
    const curIsDark = getThemeMeta(cur).isDark;
    const nextMode: ThemeColorMode = curIsDark ? "light" : "dark";
    saveThemeMode(nextMode);
    const next = resolveThemeId(family === "primer" || family === "spectrum" ? family : "primer", nextMode);
    applyUiTheme(next);
    const meta = getThemeMeta(next);
    set({ uiTheme: next, themeMode: nextMode, statusMessage: `테마 변경됨: ${meta.name}` });
  },
  openImageLightbox: (img) => set({ lightboxImage: img }),
  closeImageLightbox: () => set({ lightboxImage: null }),
  setTimelineScope: (scope) => set({ timelineScope: scope }),
  setTimelineFilter: (filter) => set({ timelineFilter: filter }),
  setAutoPlaying: (playing) => set({ autoPlaying: playing }),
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
    if (!projectIndex || get().running || launchingGame) return;
    launchingGame = true;
    try {
      if (dirty) {
        const ok = await get().saveActiveFile();
        if (!ok || get().dirty) return;
      }
      if (get().projectIndex?.root_path !== projectIndex.root_path) return;
      useLayoutStore.getState().ensurePaneVisible("console");
      set({ consoleOpen: true, running: true });
      await api.runRenpyProject(projectIndex.root_path, settings.rust_accel_enabled);
    } catch (e) {
      set({ running: false });
      get().pushLog("stderr", String(e));
    } finally {
      launchingGame = false;
    }
  },

  lintGame: async () => {
    const { projectIndex, dirty } = get();
    if (!projectIndex || get().running || launchingGame) return;
    launchingGame = true;
    try {
      if (dirty) {
        const ok = await get().saveActiveFile();
        if (!ok || get().dirty) return;
      }
      if (get().projectIndex?.root_path !== projectIndex.root_path) return;
      useLayoutStore.getState().ensurePaneVisible("console");
      set({ consoleOpen: true, running: true });
      await api.lintRenpyProject(projectIndex.root_path);
    } catch (e) {
      set({ running: false });
      get().pushLog("stderr", String(e));
    } finally {
      launchingGame = false;
    }
  },

  startExportBuild: async (req: ExportGameRequest, autoSave: boolean) => {
    const { dirty } = get();
    if (autoSave && dirty) {
      await get().saveActiveFile();
      if (get().dirty) {
        set({ statusMessage: "미저장 스크립트 저장에 실패하여 빌드를 취소했습니다." });
        return false;
      }
    }
    set({ running: true, exportRunning: true, exportArtifacts: [], exportLastResult: null });
    try {
      await api.exportRenpyGame(req);
      set({ statusMessage: "게임 배포판 빌드를 시작했습니다…" });
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({
        running: false,
        exportRunning: false,
        statusMessage: msg,
        exportLastResult: {
          success: false,
          code: null,
          destination_dir: req.destination_dir,
          artifacts: [],
          message: msg,
        },
      });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  clearExportResult: () => set({ exportArtifacts: [], exportLastResult: null }),

  reloadConfigFilesIfOpen: async () => {
    const projectIndex = get().projectIndex;
    if (!projectIndex) return;
    const root = projectIndex.root_path;
    for (const rel of ["options.rpy", "gui.rpy"]) {
      try {
        const f = await api.readScriptFile(root, rel);
        if (get().projectIndex?.root_path !== root) return;
        let replacedActive = false;
        set((s) => {
          if (s.projectIndex?.root_path !== root) return {};
          const shouldReplaceActive = s.activeFile === rel && !s.dirty;
          if (shouldReplaceActive) replacedActive = true;
          return {
            allScriptContents:
              s.activeFile === rel && s.dirty
                ? s.allScriptContents
                : { ...s.allScriptContents, [rel]: f.content },
            ...(shouldReplaceActive
              ? {
                  content: f.content,
                  savedContent: f.content,
                  blocks: f.blocks,
                  fileHasBom: Boolean(f.has_bom),
                  fileLineEnding: f.line_ending === "crlf" ? "crlf" : api.detectLineEnding(f.content),
                  fileDiskHash: f.content_hash ?? null,
                  dirty: false,
                }
              : {}),
          };
        });
        if (replacedActive) {
          cancelEditorTimers();
          resetEditBurst();
        }
      } catch {
        // file may not exist
      }
    }
  },

  stopGame: async () => {
    await api.stopRenpyProject();
    set({ running: false, exportRunning: false });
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
    const ok = await get().applyEdit({ op: "insert_after", after_line: afterLine, text: snippet }, afterLine + 1);
    if (!ok) return;
    set({ activeWorkspace: "editor", statusMessage: "학습 예시 코드가 현재 줄 아래에 삽입되었습니다." });
  },

  loadProjectGuiDesign: async () => {
    const idx = get().projectIndex;
    const seq = ++guiLoadSeq;
    if (!idx) {
      const preset = getGuiPreset("renpy-default");
      set({
        activeGuiDesign: preset,
        activeGuiCss: serializeGuiCss(preset),
        guiCssDiagnostics: [],
        guiHasBackup: false,
        guiDesignDirty: false,
        guiPast: [],
        guiFuture: [],
        projectFonts: [],
      });
      return;
    }
    try {
      const loaded = await api.readProjectGuiDesign(idx.root_path);
      if (seq !== guiLoadSeq || get().projectIndex?.root_path !== idx.root_path) return;
      let applied: Record<string, string> = {};
      let spec: GuiThemeSpec;
      if (loaded.saved_design_json) {
        try {
          const { studioApplied, ...parsed } = JSON.parse(loaded.saved_design_json);
          applied = studioApplied ?? {};
          spec = {
            ...hydrateGuiSpecFromRpy(loaded.gui_rpy_content),
            ...parsed,
            slotOverrides: parsed.slotOverrides ?? {},
          };
        } catch {
          spec = hydrateGuiSpecFromRpy(loaded.gui_rpy_content);
        }
      } else {
        spec = hydrateGuiSpecFromRpy(loaded.gui_rpy_content);
      }
      if (loaded.resolution_width >= 320 && loaded.resolution_height >= 240) {
        spec.resolution = { width: loaded.resolution_width, height: loaded.resolution_height };
      }
      set({
        activeGuiDesign: spec,
        activeGuiCss: serializeGuiCss(spec),
        guiCssDiagnostics: [],
        guiHasBackup: loaded.has_backup,
        guiDesignDirty: false,
        guiPast: [],
        guiFuture: [],
        projectFonts: loaded.fonts,
      });
      await initBench(idx.root_path, spec, applied);
    } catch {
      if (seq !== guiLoadSeq || get().projectIndex?.root_path !== idx.root_path) return;
      const preset = getGuiPreset("renpy-default");
      set({
        activeGuiDesign: preset,
        activeGuiCss: serializeGuiCss(preset),
        guiCssDiagnostics: [],
        guiHasBackup: false,
        guiDesignDirty: false,
        guiPast: [],
        guiFuture: [],
        projectFonts: [],
      });
      await initBench(idx.root_path, preset);
    }
  },

  setActiveGuiDesign: (spec: GuiThemeSpec, cssOverride?: string, continuing = false) => {
    const nextCss = cssOverride ?? serializeGuiCss(spec);
    set({
      activeGuiDesign: spec,
      guiPast: continuing ? get().guiPast : [...get().guiPast.slice(-29), guiSnapshot(get())],
      guiFuture: [],
      activeGuiCss: nextCss,
      guiCssDiagnostics: cssOverride ? parseGuiCss(cssOverride, spec).diagnostics : [],
      guiDesignDirty: true,
    });
    syncGui();
  },

  setActiveGuiCss: (css: string) => {
    if (css === get().activeGuiCss) return;
    const now = Date.now();
    const coalesce = now - lastGuiCssEditAt < UNDO_COALESCE_MS && get().guiPast.length > 0;
    lastGuiCssEditAt = now;
    const current = get().activeGuiDesign ?? getGuiPreset("renpy-default");
    const { spec, diagnostics } = parseGuiCss(css, current);
    set({
      guiPast: coalesce ? get().guiPast : [...get().guiPast.slice(-29), guiSnapshot(get())],
      guiFuture: [],
      activeGuiCss: css,
      activeGuiDesign: spec,
      guiCssDiagnostics: diagnostics,
      guiDesignDirty: true,
    });
    syncGui();
  },

  toggleGuiPreviewSync: () =>
    set((s) => ({
      guiPreviewSyncEnabled: !s.guiPreviewSyncEnabled,
      statusMessage: !s.guiPreviewSyncEnabled
        ? "편집 미리보기에 커스텀 GUI 스타일이 적용됩니다."
        : "편집 미리보기가 기본 스타일로 표시됩니다.",
    })),

  applyActiveGuiDesign: async (opts) => {
    const { projectIndex, activeGuiDesign } = get();
    if (!projectIndex || !activeGuiDesign) return false;
    try {
      if (!await saveDraft()) {
        set({ statusMessage: useBench.getState().error || "시안 저장에 실패했습니다." });
        return false;
      }
      if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
      const { revision, applied } = useBench.getState();
      const studioApplied = { ...applied };
      if (opts.patchGuiRpy && projectIndex.scripts.some((x) => x.rel_path === "gui.rpy")) studioApplied.variables = revision;
      if (opts.writePngAssets) studioApplied.images = revision;
      if (opts.writeStylesRpy) studioApplied.styles = revision;
      const defines = compileGuiDefines(activeGuiDesign);
      const stylesRpy = opts.writeStylesRpy ? compileGuiStylesRpy(activeGuiDesign) : null;
      const generated = opts.writePngAssets ? await renderAllGuiSkinPngs(activeGuiDesign) : [];
      if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
      const result = await api.applyProjectGuiDesign(projectIndex.root_path, {
        design_json: JSON.stringify({ ...activeGuiDesign, studioApplied }, null, 2),
        gui_rpy_defines: defines,
        patch_gui_rpy: opts.patchGuiRpy,
        styles_rpy_content: stylesRpy,
        write_styles_rpy: opts.writeStylesRpy,
        png_assets: generated.map((g) => ({ rel_path: g.relPath, base64_png: g.base64 })),
        write_png_assets: opts.writePngAssets,
      });
      if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
      await get().reloadConfigFilesIfOpen();
      if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
      await get().refreshProjectIndex();
      if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
      set({
        guiHasBackup: true,
        guiDesignDirty: false,
        statusMessage: result.warnings?.join(" ") || `화면 디자인 적용 완료 · ${result.updated_files.length}개 파일 갱신 (PNG ${result.png_count}장)${
          result.backup_created ? " · 원본 자동 백업됨" : ""
        }`,
      });
      useBench.setState({ applied: studioApplied });
      get().pushLog(
        "system",
        `[화면 디자인 적용] ${result.updated_files.length}개 파일 업데이트 (PNG ${result.png_count}장)${
          result.backup_created ? " — .renpy-studio/gui-backup 에 원본 백업 생성" : ""
        }`,
      );
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `GUI 적용 실패: ${msg}` });
      get().pushLog("stderr", `[GUI 적용 실패] ${msg}`);
      return false;
    }
  },

  restoreGuiBackup: async () => {
    const idx = get().projectIndex;
    if (!idx) return false;
    try {
      const restored = await api.restoreProjectGuiBackup(idx.root_path);
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      await get().reloadConfigFilesIfOpen();
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      await get().refreshProjectIndex();
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      useBench.setState({ applied: {} });
      set({
        guiHasBackup: false,
        guiDesignDirty: false,
        guiPast: [],
        guiFuture: [],
        statusMessage: `원본 GUI 복원 완료 (${restored.length}개 항목)`,
      });
      get().pushLog("system", `[GUI 원본 복원] ${restored.length}개 파일 복원 완료`);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `원본 복원 실패: ${msg}` });
      get().pushLog("stderr", `[GUI 복원 실패] ${msg}`);
      return false;
    }
  },

  importGuiFont: async (sourcePath?: string) => {
    const idx = get().projectIndex;
    if (!idx) return null;
    try {
      let picked = sourcePath ?? null;
      if (!picked) {
        picked = await api.pickFontFile();
      }
      if (!picked || get().projectIndex?.root_path !== idx.root_path) return null;
      const rel = await api.importProjectFont(idx.root_path, picked);
      if (get().projectIndex?.root_path !== idx.root_path) return null;
      set((s) => ({
        projectFonts: s.projectFonts.includes(rel) ? s.projectFonts : [...s.projectFonts, rel].sort(),
        statusMessage: `폰트 추가됨: ${rel}`,
      }));
      return rel;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `폰트 추가 실패: ${msg}` });
      return null;
    }
  },

  importGuiFontFile: async (file: File) => {
    const idx = get().projectIndex;
    if (!idx) return null;
    try {
      const rel = await api.importProjectFontFile(idx.root_path, file);
      if (get().projectIndex?.root_path !== idx.root_path) return null;
      set((s) => ({
        projectFonts: s.projectFonts.includes(rel) ? s.projectFonts : [...s.projectFonts, rel].sort(),
        statusMessage: `폰트 추가됨: ${rel}`,
      }));
      return rel;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `폰트 추가 실패: ${msg}` });
      return null;
    }
  },
};
});
