import {initBench,leaveDraft,remapMovedAssetDraft,saveDraft,syncGui,useBench} from "./workbench";
import { create } from "zustand";
import * as api from "../lib/api";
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
  dirty: boolean;
  undoStack: string[];
  redoStack: string[];
  cursorLine: number;
  cursorCol: number;
  jumpRequest: { line: number; token: number } | null;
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
  openProjectPath: (path: string) => Promise<void>;
  openSample: () => Promise<void>;
  openFile: (relPath: string, jumpLine?: number, force?: boolean) => Promise<void>;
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
  setContentFromEditor: (next: string) => void;
  applyEdit: (patch: BlockEditPatch, focusLine?: number) => Promise<boolean>;
  saveWorkspace: () => Promise<void>;
  exportDesign: () => Promise<void>;
  saveActiveFile: () => Promise<void>;
  undo: () => void;
  redo: () => void;
  setCursorLine: (line: number, fromCodeEditor?: boolean) => void;
  setCursorPos: (line: number, col: number, fromCodeEditor?: boolean) => void;
  selectBlock: (idx: number) => void;
  refreshScene: () => Promise<void>;
  refreshGraph: () => Promise<void>;
  refreshProjectIndex: () => Promise<void>;
  preloadAllScripts: (idx: ProjectIndex) => Promise<void>;

  setWorkspace: (tab: WorkspaceTab) => void;
  setEditorMode: (mode: EditorMode) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  triggerSidebarAction: (kind: SidebarActionKind) => void;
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

  loadProjectGuiDesign: () => Promise<void>;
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
let lastCodeEditAt = 0;
const UNDO_COALESCE_MS = 500;

export const useEditorStore = create<EditorState>((set, get) => ({
  projectIndex: null,
  allScriptContents: {},
  activeFile: null,
  content: "",
  savedContent: "",
  blocks: [],
  dirty: false,
  undoStack: [],
  redoStack: [],
  cursorLine: 1,
  cursorCol: 1,
  jumpRequest: null,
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
    const [settings, runtimeCaps] = await Promise.all([
      api.getSettings(),
      api.getRuntimeCapabilities(),
    ]);
    set({ settings, runtimeCaps });
    if (runtimeCaps.is_mobile) {
      useLayoutStore.getState().applyDefaultPresetIfUnset("tablet-16x10");
    }
    await api.subscribeRunnerEvents(
      (stream, line) => get().pushLog(stream, line),
      () => set({ running: false }),
    );
    await api.subscribeExportDone((ev) => {
      set({
        running: false,
        exportRunning: false,
        exportArtifacts: ev.artifacts,
        exportLastResult: ev,
        statusMessage: ev.message,
      });
    });
    await get().openSample();
    void get().refreshManagedProjects();
  },

  preloadAllScripts: async (idx: ProjectIndex) => {
    const contents: Record<string, string> = {};
    for (const sc of idx.scripts) {
      if (sc.rel_path.startsWith("tl/")) continue;
      try {
        const f = await api.readScriptFile(idx.root_path, sc.rel_path);
        contents[sc.rel_path] = f.content;
      } catch {
        // skip unreadable scripts
      }
    }
    set({ allScriptContents: contents });
  },

  openProjectPath: async (path: string) => {
    if (!await leaveDraft()) return;
    if (get().dirty && !window.confirm("저장하지 않은 변경 사항을 버리고 프로젝트를 열까요?")) return;
    try {
      const idx = await api.openProject(path);
      set({ projectIndex: idx, activeFile: null, dirty: false, content: "", blocks: [], allScriptContents: {}, graph: null, statusMessage: `프로젝트 열림: ${idx.name}` });
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        await get().openFile(preferred.rel_path);
      }
      void get().preloadAllScripts(idx);
      await get().loadProjectGuiDesign();
      await get().refreshGraph();
    } catch (e) {
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: `열기 실패: ${String(e)}` });
    }
  },

  openSample: async () => {
    if (!await leaveDraft()) return;
    if (get().dirty && !window.confirm("저장하지 않은 변경 사항을 버리고 예제를 열까요?")) return;
    try {
      const idx = await api.openSampleProject();
      set({ projectIndex: idx, activeFile: null, dirty: false, content: "", blocks: [], allScriptContents: {}, graph: null, statusMessage: `공식 예제 로드됨: ${idx.name}` });
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        const file = await api.readScriptFile(idx.root_path, preferred.rel_path);
        // Land on first visible character scene (e.g. `show sylvie green normal` / Sylvie speaking)
        const firstShow = file.blocks.find((b) => b.kind.type === "show");
        const firstDialogueAfterShow = file.blocks.find(
          (b) => firstShow && b.start_line > firstShow.start_line && b.kind.type === "dialogue",
        );
        const initialLine = firstDialogueAfterShow?.start_line ?? firstShow?.start_line ?? 1;
        const selIdx = file.blocks.findIndex((b) => b.start_line === initialLine);
        set({
          activeFile: file.rel_path,
          content: file.content,
          savedContent: file.content,
          blocks: file.blocks,
          dirty: false,
          undoStack: [],
          redoStack: [],
          cursorLine: initialLine,
          jumpRequest: { line: initialLine, token: 1 },
          selectedBlockIndex: selIdx >= 0 ? selIdx : 0,
        });
        await get().refreshScene();
      }
      void get().preloadAllScripts(idx);
      await get().loadProjectGuiDesign();
      await get().refreshGraph();
    } catch (e) {
      get().pushLog("stderr", String(e));
      set({ statusMessage: `예제 로드 실패: ${String(e)}` });
    }
  },

  openFile: async (relPath: string, jumpLine?: number, force = false) => {
    const idx = get().projectIndex;
    if (!idx) return;
    if (get().activeFile === relPath && get().dirty) {
      set({ activeWorkspace: "editor", autoPlaying: false });
      if (jumpLine) get().setCursorLine(jumpLine);
      return;
    }
    if (!force && get().dirty && !window.confirm("저장하지 않은 스크립트 변경 사항을 버리고 다른 파일을 열까요?")) return;
    const file = await api.readScriptFile(idx.root_path, relPath);
    lastCodeEditAt = 0;
    const targetLine = jumpLine ?? 1;
    const matchIdx = file.blocks.findIndex((b) => targetLine >= b.start_line && targetLine <= b.end_line);
    set((s) => ({
      activeFile: file.rel_path,
      content: file.content,
      savedContent: file.content,
      blocks: file.blocks,
      allScriptContents: { ...s.allScriptContents, [relPath]: file.content },
      dirty: false,
      undoStack: [],
      redoStack: [],
      cursorLine: targetLine,
      selectedBlockIndex: matchIdx >= 0 ? matchIdx : null,
      jumpRequest: { line: targetLine, token: (s.jumpRequest?.token ?? 0) + 1 },
      activeWorkspace: "editor",
      autoPlaying: false,
    }));
    await get().refreshScene();
  },

  createNewProject: async (options: NewProjectOptions, useSdkGenerateGui: boolean) => {
    if (!await leaveDraft()) return false;
    if (get().dirty && !window.confirm("저장하지 않은 변경 사항을 버리고 새 프로젝트를 생성할까요?")) {
      return false;
    }
    try {
      const idx = await api.createNewProject(options, useSdkGenerateGui);
      set({
        projectIndex: idx,
        activeFile: null,
        dirty: false,
        content: "",
        savedContent: "",
        blocks: [],
        undoStack: [],
        redoStack: [],
        allScriptContents: {},
        graph: null,
        selectedCharacterVar: null,
        activeWorkspace: "editor",
        exportArtifacts: [],
        exportLastResult: null,
        statusMessage: `새 프로젝트 생성됨: ${idx.name}`,
      });
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        await get().openFile(preferred.rel_path, 1, true);
      }
      void get().preloadAllScripts(idx);
      await get().loadProjectGuiDesign();
      void get().refreshManagedProjects();
      await get().refreshGraph();
      return true;
    } catch (e) {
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
    if (!await leaveDraft()) return false;
    if (get().dirty && !window.confirm("저장하지 않은 변경 사항을 버리고 ZIP 프로젝트를 가져올까요?")) {
      return false;
    }
    try {
      const idx = await api.importProjectZipFile(file);
      set({
        projectIndex: idx,
        activeFile: null,
        dirty: false,
        content: "",
        savedContent: "",
        blocks: [],
        undoStack: [],
        redoStack: [],
        allScriptContents: {},
        graph: null,
        selectedCharacterVar: null,
        activeWorkspace: "editor",
        statusMessage: `ZIP 프로젝트 가져옴: ${idx.name}`,
      });
      const preferred =
        idx.scripts.find((s) => s.rel_path.toLowerCase() === "script.rpy") ?? idx.scripts[0];
      if (preferred) {
        await get().openFile(preferred.rel_path, 1, true);
      }
      void get().preloadAllScripts(idx);
      await get().loadProjectGuiDesign();
      void get().refreshManagedProjects();
      await get().refreshGraph();
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `ZIP 가져오기 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  deleteManagedProject: async (rootPath: string) => {
    try {
      await api.deleteManagedProject(rootPath);
      await get().refreshManagedProjects();
      if (get().projectIndex?.root_path === rootPath) {
        await get().openSample();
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
    if (get().dirty && !window.confirm("저장하지 않은 스크립트 변경 사항을 버리고 새 파일을 생성할까요?")) {
      return false;
    }
    try {
      const created = await api.createScriptFile(idx.root_path, relPath, initialContent);
      set((s) => ({
        allScriptContents: { ...s.allScriptContents, [created.rel_path]: created.content },
        statusMessage: `새 파일 생성됨: ${created.rel_path}`,
      }));
      await get().refreshProjectIndex();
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
    set({
      projectIndex: res.index,
      statusMessage: `${kind === "image" ? "이미지" : "오디오"} ${res.added.length}개 추가됨 (${
        api.isTauri() ? targetSubdir || "game/" : "브라우저 미리보기 세션"
      })`,
    });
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
        if (picked.length === 0) return 0;
        const res = await api.importAssetFiles(idx.root_path, picked, targetSubdir);
        set({
          projectIndex: res.index,
          statusMessage: `${kind === "image" ? "이미지" : "오디오"} ${res.added.length}개 추가됨 (${targetSubdir || "game/"})`,
        });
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
      set({
        projectIndex: res.index,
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
      set({
        projectIndex: res.index,
        statusMessage: res.from === res.to ? "같은 폴더입니다" : `이동됨: ${res.to}`,
      });
      if (res.from !== res.to) {
        await remapMovedAssetDraft(kind, res.from, res.to);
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
    const patch: BlockEditPatch = {
      op: "replace_kind",
      start_line: orig.line,
      end_line: orig.line,
      indent: 0,
      kind: {
        type: "define_character",
        var_name: orig.var_name,
        display_name: next.display_name.trim() || orig.display_name,
        color: next.color?.trim() || null,
        image_tag: next.image_tag?.trim() || null,
      },
    };
    try {
      if (orig.file === activeFile) {
        await get().applyEdit(patch, get().cursorLine);
      } else {
        const filePayload = await api.readScriptFile(projectIndex.root_path, orig.file);
        const updated = await api.applyBlockEdit(orig.file, filePayload.content, patch);
        await api.saveScriptFile(projectIndex.root_path, orig.file, updated.content);
        set((s) => ({
          allScriptContents: { ...s.allScriptContents, [orig.file]: updated.content },
        }));
      }
      const latestContents = get().allScriptContents;
      const nonTl = Object.fromEntries(Object.entries(latestContents).filter(([k]) => !k.startsWith("tl/")));
      const updatedChars = extractCharactersFromFiles(nonTl);
      set((s) => ({
        projectIndex: s.projectIndex ? { ...s.projectIndex, characters: updatedChars } : null,
        statusMessage: `캐릭터 정의 업데이트됨: ${orig.var_name} (${orig.file}:L${orig.line})`,
      }));
      await get().refreshScene();
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ statusMessage: `캐릭터 정의 수정 실패: ${msg}` });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  setContentFromEditor: (next: string) => {
    const prev = get().content;
    const active = get().activeFile;
    if (next === prev) return;
    const now = Date.now();
    const lineDelta = Math.abs(next.length - prev.length);
    const newlineChanged =
      next.includes("\n") !== prev.includes("\n") ||
      next.split("\n").length !== prev.split("\n").length;
    const coalesce =
      lastCodeEditAt > 0 &&
      now - lastCodeEditAt < UNDO_COALESCE_MS &&
      lineDelta <= 12 &&
      !newlineChanged &&
      get().undoStack.length > 0;
    lastCodeEditAt = now;
    set((s) => ({
      content: next,
      allScriptContents: active ? { ...s.allScriptContents, [active]: next } : s.allScriptContents,
      dirty: next !== s.savedContent,
      undoStack: coalesce ? s.undoStack : [...s.undoStack.slice(-49), prev],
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
    if (!projectIndex || !activeFile) return false;
    try {
      const updated = await api.applyBlockEdit(activeFile, content, patch);
      if (get().content !== content || get().activeFile !== activeFile || get().projectIndex?.root_path !== projectIndex.root_path) return false;
      lastCodeEditAt = 0;
      const nextLine = focusLine ?? get().cursorLine;
      const sel = updated.blocks.findIndex((b) => nextLine >= b.start_line && nextLine <= b.end_line);
      set((s) => ({
        content: updated.content,
        blocks: updated.blocks,
        allScriptContents: { ...s.allScriptContents, [activeFile]: updated.content },
        dirty: updated.content !== s.savedContent,
        undoStack: [...s.undoStack.slice(-49), content],
        redoStack: [],
        cursorLine: nextLine,
        selectedBlockIndex: sel >= 0 ? sel : null,
        jumpRequest: { line: nextLine, token: (s.jumpRequest?.token ?? 0) + 1 },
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

  saveWorkspace: async () => {
    if(get().activeWorkspace==="gui"){await saveDraft();return}
    await get().saveActiveFile()
  },
  exportDesign: async () => {
    const {activeWorkspace, activeGuiDesign, activeGuiCss} = get();
    if (activeWorkspace === "gui" && activeGuiDesign) {
      const blob = new Blob([exportThemePackJson(activeGuiDesign, activeGuiCss)], {type: "application/json"});
      try {
        if (await api.downloadBlobOrSave(blob, activeGuiDesign.presetId + ".renpy-gui.json", "화면 디자인", ["json"])) {
          set({statusMessage: "디자인을 JSON 파일로 내보냈습니다."});
        }
      } catch (err) {
        set({statusMessage: "디자인 내보내기 실패 " + String(err)});
      }
      return;
    }
    return get().saveActiveFile();
  },

  saveActiveFile: async () => {
    const { projectIndex, activeFile, content } = get();
    if (!projectIndex || !activeFile) return;
    lastCodeEditAt = 0;
    try {
      const saved = await api.saveScriptFile(projectIndex.root_path, activeFile, content);
      if (get().activeFile !== activeFile || get().projectIndex?.root_path !== projectIndex.root_path) return;
      const editedDuringSave = get().content !== content;
      const msg = editedDuringSave
        ? `저장 후 추가 수정됨: ${activeFile}`
        : !api.isTauri()
          ? `임시 저장됨 (브라우저 세션): ${activeFile}`
          : `저장 완료: ${activeFile}`;
      set((s) => ({
        blocks: s.content === content ? saved.blocks : s.blocks,
        savedContent: content,
        allScriptContents: { ...s.allScriptContents, [activeFile]: s.content },
        dirty: s.content !== content,
        statusMessage: msg,
      }));
      useUiOverlayStore.getState().announce(msg);
      await get().refreshProjectIndex();
      await get().refreshGraph();
    } catch (e) {
      const errMsg = `저장 실패: ${String(e)}`;
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: errMsg });
      useUiOverlayStore.getState().announce(errMsg);
    }
  },

  undo: () => {
    if (get().activeWorkspace === "gui") {
      if(useBench.getState().current?.data.kind!=="gui"){
        document.querySelector<HTMLButtonElement>('.asset-modal [data-edit="undo"]')?.click();return
      }
      if(!useBench.getState().editing)return
      const state = get();
      const entry = state.guiPast.at(-1);
      if (entry) set({...entry, guiPast: state.guiPast.slice(0, -1), guiFuture: [...state.guiFuture, guiSnapshot(state)]});
      if(entry)syncGui();
      return;
    }
    const { undoStack, content, activeFile } = get();
    if (undoStack.length === 0) return;
    lastCodeEditAt = 0;
    const prev = undoStack[undoStack.length - 1];
    set((s) => ({
      content: prev,
      allScriptContents: activeFile ? { ...s.allScriptContents, [activeFile]: prev } : s.allScriptContents,
      dirty: prev !== s.savedContent,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...s.redoStack.slice(-49), content],
    }));
    void api.parseScriptContent(prev).then((blocks) => {
      if (get().content !== prev) return;
      const line = get().cursorLine;
      const sel = blocks.findIndex((b) => line >= b.start_line && line <= b.end_line);
      set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null });
      void get().refreshScene();
    });
  },

  redo: () => {
    if (get().activeWorkspace === "gui") {
      if(useBench.getState().current?.data.kind!=="gui"){
        document.querySelector<HTMLButtonElement>('.asset-modal [data-edit="redo"]')?.click();return
      }
      if(!useBench.getState().editing)return
      const state = get();
      const entry = state.guiFuture.at(-1);
      if (entry) set({...entry, guiFuture: state.guiFuture.slice(0, -1), guiPast: [...state.guiPast, guiSnapshot(state)]});
      if(entry)syncGui();
      return;
    }
    const { redoStack, content, activeFile } = get();
    if (redoStack.length === 0) return;
    lastCodeEditAt = 0;
    const next = redoStack[redoStack.length - 1];
    set((s) => ({
      content: next,
      allScriptContents: activeFile ? { ...s.allScriptContents, [activeFile]: next } : s.allScriptContents,
      dirty: next !== s.savedContent,
      undoStack: [...s.undoStack.slice(-49), content],
      redoStack: redoStack.slice(0, -1),
    }));
    void api.parseScriptContent(next).then((blocks) => {
      if (get().content !== next) return;
      const line = get().cursorLine;
      const sel = blocks.findIndex((b) => line >= b.start_line && line <= b.end_line);
      set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null });
      void get().refreshScene();
    });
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
      void get().refreshScene();
    }, 50);
  },

  selectBlock: (idx: number) => {
    const b = get().blocks[idx];
    if (!b) return;
    set((s) => ({
      selectedBlockIndex: idx,
      cursorLine: b.start_line,
      jumpRequest: { line: b.start_line, token: (s.jumpRequest?.token ?? 0) + 1 },
      autoPlaying: false,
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
    if (!projectIndex) return;
    if (dirty) await get().saveActiveFile();
    if (get().dirty) return;
    useLayoutStore.getState().ensurePaneVisible("console");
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
    if (get().dirty) return;
    useLayoutStore.getState().ensurePaneVisible("console");
    set({ consoleOpen: true, running: true });
    try {
      await api.lintRenpyProject(projectIndex.root_path);
    } catch (e) {
      set({ running: false });
      get().pushLog("stderr", String(e));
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
    const { projectIndex, activeFile } = get();
    if (!projectIndex) return;
    for (const rel of ["options.rpy", "gui.rpy"]) {
      try {
        const f = await api.readScriptFile(projectIndex.root_path, rel);
        set((s) => ({
          allScriptContents: { ...s.allScriptContents, [rel]: f.content },
          ...(activeFile === rel
            ? { content: f.content, savedContent: f.content, blocks: f.blocks, dirty: false }
            : {}),
        }));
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
    await get().applyEdit({ op: "insert_after", after_line: afterLine, text: snippet }, afterLine + 1);
    set({ activeWorkspace: "editor", statusMessage: "학습 예시 코드가 현재 줄 아래에 삽입되었습니다." });
  },

  loadProjectGuiDesign: async () => {
    const idx = get().projectIndex;
    if (!idx) {
      const preset = getGuiPreset("renpy-default");
      set({
        activeGuiDesign: preset,
        activeGuiCss: serializeGuiCss(preset),
        guiCssDiagnostics: [],
        guiHasBackup: false,
        guiDesignDirty: false, guiPast: [], guiFuture: [],
        projectFonts: [],
      });
      return;
    }
    try {
      const loaded = await api.readProjectGuiDesign(idx.root_path);
      if(get().projectIndex?.root_path!==idx.root_path)return
      let applied:Record<string,string>={}
      let spec: GuiThemeSpec;
      if (loaded.saved_design_json) {
        try {
          const {studioApplied,...parsed}=JSON.parse(loaded.saved_design_json);
          applied=studioApplied??{}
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
        guiDesignDirty: false, guiPast: [], guiFuture: [],
        projectFonts: loaded.fonts,
      });
      await initBench(idx.root_path,spec,applied);
    } catch {
      if(get().projectIndex?.root_path!==idx.root_path)return
      const preset = getGuiPreset("renpy-default");
      set({
        activeGuiDesign: preset,
        activeGuiCss: serializeGuiCss(preset),
        guiCssDiagnostics: [],
        guiHasBackup: false,
        guiDesignDirty: false, guiPast: [], guiFuture: [],
        projectFonts: [],
      });
      await initBench(idx.root_path,preset)
    }
  },

  setActiveGuiDesign: (spec: GuiThemeSpec, cssOverride?: string, continuing = false) => {
    const nextCss = cssOverride ?? serializeGuiCss(spec);
    set({
      activeGuiDesign: spec,
      guiPast: continuing ? get().guiPast : [...get().guiPast.slice(-29), guiSnapshot(get())], guiFuture: [],
      activeGuiCss: nextCss,
      guiCssDiagnostics: cssOverride ? parseGuiCss(cssOverride, spec).diagnostics : [],
      guiDesignDirty: true,
    });
    syncGui();
  },

  setActiveGuiCss: (css: string) => {
    if (css === get().activeGuiCss) return;
    const current = get().activeGuiDesign ?? getGuiPreset("renpy-default");
    const { spec, diagnostics } = parseGuiCss(css, current);
    set({
      guiPast: [...get().guiPast.slice(-29), guiSnapshot(get())], guiFuture: [],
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
      if(!await saveDraft()){set({statusMessage:useBench.getState().error||"시안 저장에 실패했습니다."});return false}
      const {revision,applied}=useBench.getState()
      const studioApplied={...applied}
      if(opts.patchGuiRpy&&projectIndex.scripts.some(x=>x.rel_path==="gui.rpy"))studioApplied.variables=revision
      if(opts.writePngAssets)studioApplied.images=revision
      if(opts.writeStylesRpy)studioApplied.styles=revision
      const defines = compileGuiDefines(activeGuiDesign);
      const stylesRpy = opts.writeStylesRpy ? compileGuiStylesRpy(activeGuiDesign) : null;
      const generated = opts.writePngAssets ? await renderAllGuiSkinPngs(activeGuiDesign) : [];
      const result = await api.applyProjectGuiDesign(projectIndex.root_path, {
        design_json: JSON.stringify({...activeGuiDesign,studioApplied}, null, 2),
        gui_rpy_defines: defines,
        patch_gui_rpy: opts.patchGuiRpy,
        styles_rpy_content: stylesRpy,
        write_styles_rpy: opts.writeStylesRpy,
        png_assets: generated.map((g) => ({ rel_path: g.relPath, base64_png: g.base64 })),
        write_png_assets: opts.writePngAssets,
      });
      await get().reloadConfigFilesIfOpen();
      await get().refreshProjectIndex();
      set({
        guiHasBackup: true,
        guiDesignDirty: false,
        statusMessage: result.warnings?.join(" ") || `화면 디자인 적용 완료 · ${result.updated_files.length}개 파일 갱신 (PNG ${result.png_count}장)${
          result.backup_created ? " · 원본 자동 백업됨" : ""
        }`,
      });
      useBench.setState({applied:studioApplied})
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
      await get().reloadConfigFilesIfOpen();
      await get().refreshProjectIndex();
      useBench.setState({applied:{}});
      set({
        guiHasBackup: false,
        guiDesignDirty: false, guiPast: [], guiFuture: [],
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
      if (!picked) return null;
      const rel = await api.importProjectFont(idx.root_path, picked);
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
}));
