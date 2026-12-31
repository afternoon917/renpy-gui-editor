import {cancelRecoveryTimer,clearCurrentRecovery,initBench,leaveDraft,remapMovedAssetDraft,resumeRecoveryTimer,saveDraft,syncGui,useBench} from "./workbench";
import { create } from "zustand";
import * as api from "../lib/api";
import {
  type AssetPathReference,
  findAssetPathReferences,
  replaceAssetPathReferences,
} from "../lib/assetReferences";
import { mergeFileCharacters } from "../lib/characterForm";
import { confirmAction, confirmUnsaved } from "../lib/confirmDialog";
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
import { extractCharactersFromFiles, moveResultLine } from "../lib/renpyParser";
import {
  exportThemePackJson,
  compileGuiStylesRpy,
  getGuiPreset,
  hydrateGuiSpecFromRpy,
  parseGuiCss,
  pickSourceDefines,
  sanitizeGuiSpec,
  serializeGuiCss,
} from "../lib/guiDesign";
import {
  changedSpecPaths,
  definesToApply,
  type ExternalGuiMerge,
  lastAppliedDefines,
  mergeExternalGuiEdits,
} from "../lib/guiExternalEdits";
import { renderAllGuiSkinPngs } from "../lib/guiSkinRenderer";
import {
  adoptScriptRecords,
  clearLiveScriptRecord,
  clearScriptRecords,
  removeScriptRecord,
  saveLiveScriptRecord,
  type ScriptRecord,
} from "../lib/scriptRecovery";
import { placeSnippet } from "../lib/snippetPlacement";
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

/** boolean 반환만으로 알 수 없는 취소·실패를 구분할 때 넘기는 출력 인자 */
export interface CreateOutcome {
  status?: "created" | "cancelled" | "failed";
  error?: string;
}

const GUI_STYLES_FILE = "gui_studio_styles.rpy";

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
  /** 마지막 프로젝트 열기·생성·가져오기·삭제 실패 사유. 성공하거나 사용자가 취소하면 null. */
  lastProjectError: string | null;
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
  createNewProject: (
    options: NewProjectOptions,
    useSdkGenerateGui: boolean,
    outcome?: CreateOutcome,
  ) => Promise<boolean>;
  refreshManagedProjects: () => Promise<void>;
  importProjectZip: (file: File) => Promise<boolean>;
  deleteManagedProject: (rootPath: string) => Promise<boolean>;
  createNewScript: (relPath: string, initialContent: string, outcome?: CreateOutcome) => Promise<boolean>;
  importAssetCopies: (kind: "image" | "audio", dir: string, files: File[]) => Promise<string[]>;
  importProjectAssets: (kind: "image" | "audio", targetSubdir: string, browserFiles?: File[]) => Promise<number>;
  createAssetFolder: (relFolder: string) => Promise<string | null>;
  /** 이동하면 끊기는 경로 참조. unread는 읽지 못해 확인하지 못한 스크립트다. */
  previewAssetMoveReferences: (
    fromRel: string,
  ) => Promise<{ refs: AssetPathReference[]; unread: string[]; sources: Record<string, string> }>;
  moveAssetFile: (
    kind: "image" | "audio",
    fromRel: string,
    targetFolder: string,
    opts?: { updateReferences?: boolean },
  ) => Promise<string | null>;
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
  /** 앱이 곧 고쳐 쓸 파일이 편집 중이면 먼저 저장하게 한다. false면 작업을 중단해야 한다. */
  ensureTargetsClean: (paths: string[]) => Promise<boolean>;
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
let pendingOpenPath: string | null = null;
let projectLoadSeq = 0;
let graphSeq = 0;
let indexSeq = 0;
let guiLoadSeq = 0;
let saveSeq = 0;
let activeSavePromise: Promise<boolean> | null = null;
let saveQueued = false;
let launchingGame = false;
let initDone = false;
let runnerUnlisten: (() => void) | null = null;
let exportUnlisten: (() => void) | null = null;
let lastGuiCssEditAt = 0;
let lastGuiSpecEdit: { key: string; at: number } | null = null;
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

/** 프로젝트를 다시 훑는다. 그 사이 가져오기·이동 등이 목록을 바꿨으면 낡은 결과이므로 한 번 더 훑는다. */
async function rescanProject(root: string): Promise<ProjectIndex | null> {
  const seq = ++indexSeq;
  for (;;) {
    const before = useEditorStore.getState().projectIndex;
    if (before?.root_path !== root) return null;
    const next = await api.openProject(root);
    if (seq !== indexSeq) return null;
    if (useEditorStore.getState().projectIndex === before) return next;
  }
}

function assetPaths(idx: ProjectIndex): ReadonlySet<string> {
  return new Set([...idx.images, ...idx.audio].map((a) => a.rel_path));
}

/** 색인에 있는 `file`의 캐릭터를 `content`의 정의로 맞춘 색인. 달라진 것이 없으면 null. */
function withFileCharacters(idx: ProjectIndex | null, file: string | null, content: string): ProjectIndex | null {
  if (!idx || !file || file.startsWith("tl/")) return null;
  const next = extractCharactersFromFiles({ [file]: content });
  if (JSON.stringify(next) === JSON.stringify(idx.characters.filter((c) => c.file === file))) return null;
  return { ...idx, characters: mergeFileCharacters(idx.characters, file, next) };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const promptedScriptRecovery = new Set<string>();
let scriptRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
let scriptRecoveryWarned = false;
const SCRIPT_RECOVERY_DELAY_MS = 1000;
/** 디스크가 바뀐 파일에 복구한 내용. 이 내용이 편집 기록에 남아 있는 동안만 옛 기준 해시를 쓴다. */
let recoveredEdit: { root: string; file: string; diskHash: string | null; content: string; baseHash: string | null } | null =
  null;

/** 저장할 때 디스크와 비교할 해시. 복구한 내용을 되돌린 뒤의 편집은 화면에 읽어 온 디스크 내용이 기준이다. */
function expectedDiskHash(s: EditorState): string | null {
  const rec = recoveredEdit;
  if (!rec || s.activeFile !== rec.file || s.fileDiskHash !== rec.diskHash || s.projectIndex?.root_path !== rec.root) {
    return s.fileDiskHash;
  }
  const saved = normalizeLf(s.savedContent);
  const path = [s.content, ...s.undoStack.map((e) => e.content).reverse()];
  const last = path.find((c) => c === rec.content || normalizeLf(c) === saved);
  return last === undefined || last === rec.content ? rec.baseHash : s.fileDiskHash;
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

function resetGuiEditBurst() {
  lastGuiCssEditAt = 0;
  lastGuiSpecEdit = null;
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

  /**
   * 저장하지 않은 스크립트를 저장하거나 버릴지 묻는다. discarded는 버리기로 한 내용이며,
   * 다시 넘기면 그 뒤에 추가로 입력한 내용이 있을 때만 한 번 더 묻는다.
   */
  const settleDirtyScript = async (
    question: string,
    discarded: string | null = null,
  ): Promise<{ ok: boolean; discarded: string | null }> => {
    if (!get().dirty || get().content === discarded) return { ok: true, discarded };
    const choice = await confirmUnsaved({
      title: "저장하지 않은 스크립트",
      message: `‘${get().activeFile ?? "스크립트"}’의 변경 사항을 저장하고 ${question}`,
      saveLabel: "저장 후 계속",
      discardLabel: "버리기",
      cancelLabel: "취소",
    });
    if (choice === "cancel") return { ok: false, discarded };
    if (choice === "save") return { ok: await get().saveActiveFile(), discarded };
    return { ok: true, discarded: get().content };
  };

  /** 프로젝트를 읽는 동안 새로 생긴 변경을 교체 직전에 다시 확인한다. */
  const settleEditsDuringLoad = async (question: string, discarded: string | null): Promise<boolean> => {
    if (!(await settleDirtyScript(question, discarded)).ok) return false;
    if (useBench.getState().dirty && !(await leaveDraft())) return false;
    cancelEditorTimers();
    resetEditBurst();
    return true;
  };

  /** 이전 세션의 스크립트 복구본을 최신순으로 묻고, 복구하면 저장하지 않은 버퍼로 연다. */
  const offerScriptRecovery = async (root: string, records: ScriptRecord[]): Promise<void> => {
    const sameRoot = () => get().projectIndex?.root_path === root;
    for (const rec of records) {
      if (promptedScriptRecovery.has(rec.id)) continue;
      const missing = !get().projectIndex?.scripts.some((x) => x.rel_path === rec.path);
      let changed = false;
      if (!missing) {
        try {
          const disk = await api.readScriptFile(root, rec.path);
          if (!sameRoot()) return;
          if (normalizeLf(disk.content) === normalizeLf(rec.content)) {
            removeScriptRecord(root, rec.id);
            continue;
          }
          changed = Boolean(rec.baseHash && disk.content_hash && disk.content_hash !== rec.baseHash);
        } catch {
          // 읽을 수 없는 파일의 복구본은 그대로 둔다.
          continue;
        }
      }
      const choice = await confirmUnsaved({
        title: "스크립트 복구",
        message: `저장하지 않은 ‘${rec.path}’ 편집 내용(${new Date(rec.time).toLocaleString("ko-KR")})을 복구할까요?${
          missing
            ? "\n이 파일은 디스크에서 삭제되었거나 이름이 바뀌었습니다."
            : changed
              ? "\n그 뒤에 디스크의 파일이 바뀌었습니다. 복구한 내용을 저장할 때 덮어쓸지 다시 확인합니다."
              : ""
        }\n복구한 내용은 저장하기 전까지 파일에 쓰지 않습니다.`,
        saveLabel: "복구",
        discardLabel: "버리기",
        cancelLabel: "나중에",
        wait: true,
      });
      if (!sameRoot()) return;
      if (choice === "discard") {
        removeScriptRecord(root, rec.id);
        continue;
      }
      if (choice === "cancel") {
        promptedScriptRecovery.add(rec.id);
        continue;
      }
      if (get().dirty) {
        set({ statusMessage: "편집 중인 스크립트가 있어 복구하지 않았습니다. 복구본은 보관되어 있습니다." });
        return;
      }
      if (missing) {
        const blocks = await api.parseScriptContent(rec.content);
        if (!sameRoot() || get().dirty) return;
        openFileSeq += 1;
        pendingOpenPath = null;
        cancelEditorTimers();
        resetEditBurst();
        set((s) => ({
          activeFile: rec.path,
          content: rec.content,
          savedContent: "",
          blocks,
          encodingWarning: null,
          fileHasBom: Boolean(rec.hasBom),
          fileLineEnding: rec.lineEnding === "crlf" ? "crlf" : "lf",
          fileDiskHash: rec.baseHash,
          allScriptContents: { ...s.allScriptContents, [rec.path]: rec.content },
          dirty: true,
          undoStack: [],
          redoStack: [],
          cursorLine: 1,
          cursorCol: 1,
          selectedBlockIndex: null,
          selectionRestore: null,
          activeWorkspace: "editor",
        }));
      } else {
        if (!(await get().openFile(rec.path, rec.cursorLine || 1, true)) || get().encodingWarning) return;
        get().setContentFromEditor(rec.content);
        // 이전 기준 해시를 유지해야 그 사이의 외부 변경을 저장할 때 알아챈다.
        if (changed) {
          recoveredEdit = { root, file: rec.path, diskHash: get().fileDiskHash, content: rec.content, baseHash: rec.baseHash };
          // 이어서 입력한 글자가 복구 단계와 합쳐지면 복구한 내용이 기록에서 사라진다.
          resetEditBurst();
        }
      }
      if (get().activeFile !== rec.path || get().content !== rec.content) return;
      if (flushScriptRecovery()) removeScriptRecord(root, rec.id);
      else promptedScriptRecovery.add(rec.id);
      const rest = records.length - records.indexOf(rec) - 1;
      set({
        statusMessage: `‘${rec.path}’ 편집 내용을 복구했습니다 (저장하려면 Ctrl+S)${
          rest > 0 ? ` · 남은 복구본 ${rest}개는 다음에 열 때 확인합니다` : ""
        }`,
      });
      return;
    }
  };

  /** tl/과 아직 읽지 않은 파일까지 디스크에서 읽는다. 열린 파일은 편집 중인 내용을 쓴다. */
  const readAllSources = async (root: string): Promise<{ sources: Record<string, string>; unread: string[] }> => {
    const { projectIndex, allScriptContents, activeFile, content } = get();
    const names = new Set([...(projectIndex?.scripts ?? []).map((x) => x.rel_path), ...Object.keys(allScriptContents)]);
    const sources: Record<string, string> = {};
    const unread: string[] = [];
    if (activeFile) names.delete(activeFile);
    await Promise.all(
      Array.from(names, async (rel) => {
        try {
          sources[rel] = (await api.readScriptFile(root, rel)).content;
        } catch {
          unread.push(rel);
        }
      }),
    );
    if (activeFile) sources[activeFile] = get().activeFile === activeFile ? get().content : content;
    return { sources, unread: unread.sort() };
  };

  const updateAssetPathReferences = async (
    root: string,
    from: string,
    to: string,
    assets: ReadonlySet<string>,
  ): Promise<{ count: number; files: number; unsaved: boolean; failed: string[] }> => {
    const { sources, unread } = await readAllSources(root);
    const result = { count: 0, files: 0, unsaved: false, failed: unread };
    const targets = new Set(findAssetPathReferences(sources, from, assets).map((r) => r.file));
    for (const file of targets) {
      if (get().projectIndex?.root_path !== root) break;
      try {
        if (file === get().activeFile) {
          const wasDirty = get().dirty;
          const next = replaceAssetPathReferences(get().content, from, to, assets);
          if (next.count === 0) continue;
          resetEditBurst();
          get().setContentFromEditor(next.content);
          resetEditBurst();
          if (get().content !== next.content) throw new Error("읽기 전용 파일입니다.");
          // 이미 편집 중이던 파일은 저장 시점을 사용자에게 맡긴다.
          if (wasDirty) result.unsaved = true;
          else if (!(await get().saveActiveFile())) throw new Error("저장하지 못했습니다.");
          result.count += next.count;
          result.files += 1;
          continue;
        }
        const disk = await api.readScriptFile(root, file);
        if (disk.encoding_warning) throw new Error("비-UTF-8 인코딩");
        const next = replaceAssetPathReferences(disk.content, from, to, assets);
        if (next.count === 0) continue;
        if (get().projectIndex?.root_path !== root) break;
        await api.saveScriptFile(root, file, next.content, {
          lineEnding: disk.line_ending,
          hasBom: disk.has_bom,
          expectedHash: disk.content_hash,
        });
        if (get().projectIndex?.root_path !== root) break;
        // 이 캐시를 쓰는 기능들은 열어 본 적 없는 tl/ 파일이 없다고 전제한다.
        set((s) =>
          file.startsWith("tl/") && !(file in s.allScriptContents)
            ? {}
            : { allScriptContents: { ...s.allScriptContents, [file]: next.content } },
        );
        result.count += next.count;
        result.files += 1;
      } catch (e) {
        result.failed.push(file);
        get().pushLog("stderr", `[경로 참조 수정 실패] ${file}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return result;
  };

  return {
  projectIndex: null,
  lastProjectError: null,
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
    set({ lastProjectError: null });
    const question = "다른 프로젝트를 열까요?";
    const first = await settleDirtyScript(question);
    if (!first.ok || !(await leaveDraft())) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.openProject(path);
      if (seq !== projectLoadSeq) return false;
      if (!(await settleEditsDuringLoad(question, first.discarded)) || seq !== projectLoadSeq) return false;
      set(projectResetFields(idx, `프로젝트 열림: ${idx.name}`));
      const recovery = adoptScriptRecords(idx.root_path);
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
      if (seq === projectLoadSeq) void offerScriptRecovery(idx.root_path, recovery);
      return true;
    } catch (e) {
      if (seq !== projectLoadSeq) return false;
      get().pushLog("stderr", String(e));
      set({ consoleOpen: true, statusMessage: `열기 실패: ${String(e)}`, lastProjectError: errorText(e) });
      return false;
    }
  },

  openSample: async (force = false) => {
    set({ lastProjectError: null });
    const question = "예제를 열까요?";
    const first = force ? { ok: true, discarded: null } : await settleDirtyScript(question);
    if (!first.ok || (!force && !(await leaveDraft()))) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.openSampleProject();
      if (seq !== projectLoadSeq) return false;
      if (!force) {
        if (!(await settleEditsDuringLoad(question, first.discarded)) || seq !== projectLoadSeq) return false;
      }
      set(projectResetFields(idx, `공식 예제 로드됨: ${idx.name}`));
      const recovery = adoptScriptRecords(idx.root_path);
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
      if (seq === projectLoadSeq) void offerScriptRecovery(idx.root_path, recovery);
      return true;
    } catch (e) {
      if (seq !== projectLoadSeq) return false;
      get().pushLog("stderr", String(e));
      set({ statusMessage: `예제 로드 실패: ${String(e)}`, lastProjectError: errorText(e) });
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
      // 아직 열리는 중인 다른 파일보다 마지막 클릭이 우선한다.
      if (pendingOpenPath && pendingOpenPath !== relPath) {
        openFileSeq += 1;
        pendingOpenPath = null;
      }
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
    pendingOpenPath = relPath;
    const root = idx.root_path;
    const prevActive = get().activeFile;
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
          nextContents[prevActive] = s.savedContent;
        }
        // 버린 버퍼에서 색인에 올린 캐릭터 정의도 함께 버린다.
        const nextIndex =
          s.activeFile && s.content !== nextContents[s.activeFile]
            ? withFileCharacters(s.projectIndex, s.activeFile, nextContents[s.activeFile])
            : null;
        return {
          ...(nextIndex ? { projectIndex: nextIndex } : {}),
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
    } finally {
      if (seq === openFileSeq) pendingOpenPath = null;
    }
  },

  createNewProject: async (options: NewProjectOptions, useSdkGenerateGui: boolean, outcome = {}) => {
    set({ lastProjectError: null });
    outcome.status = "cancelled";
    const first = await settleDirtyScript("새 프로젝트를 생성할까요?");
    if (!first.ok || !(await leaveDraft())) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.createNewProject(options, useSdkGenerateGui);
      if (seq !== projectLoadSeq) return false;
      if (!(await settleEditsDuringLoad("새로 만든 프로젝트를 열까요?", first.discarded))) {
        set({ statusMessage: `새 프로젝트를 만들었지만 열지 않았습니다: ${idx.name}` });
        void get().refreshManagedProjects();
        return false;
      }
      if (seq !== projectLoadSeq) return false;
      set(projectResetFields(idx, `새 프로젝트 생성됨: ${idx.name}`));
      outcome.status = "created";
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
      outcome.status = "failed";
      outcome.error = msg;
      set({ statusMessage: `새 프로젝트 생성 실패: ${msg}`, lastProjectError: msg });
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
    set({ lastProjectError: null });
    const first = await settleDirtyScript("ZIP 프로젝트를 가져올까요?");
    if (!first.ok || !(await leaveDraft())) return false;
    const seq = ++projectLoadSeq;
    cancelEditorTimers();
    resetEditBurst();
    try {
      const idx = await api.importProjectZipFile(file);
      if (seq !== projectLoadSeq) return false;
      if (!(await settleEditsDuringLoad("가져온 프로젝트를 열까요?", first.discarded))) {
        set({ statusMessage: `ZIP을 가져왔지만 열지 않았습니다: ${idx.name}` });
        void get().refreshManagedProjects();
        return false;
      }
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
      set({ statusMessage: `ZIP 가져오기 실패: ${msg}`, lastProjectError: msg });
      get().pushLog("stderr", msg);
      return false;
    }
  },

  deleteManagedProject: async (rootPath: string) => {
    const wasActive = get().projectIndex?.root_path === rootPath;
    set({ lastProjectError: null });
    if (wasActive) cancelRecoveryTimer();
    try {
      await api.deleteManagedProject(rootPath);
    } catch (e) {
      const msg = errorText(e);
      if (wasActive) resumeRecoveryTimer();
      set({ statusMessage: `프로젝트 삭제 실패: ${msg}`, lastProjectError: msg });
      get().pushLog("stderr", msg);
      return false;
    }
    try {
      if (wasActive && get().projectIndex?.root_path === rootPath) {
        cancelEditorTimers();
        resetEditBurst();
        set({ dirty: false });
        await clearCurrentRecovery();
      }
      clearScriptRecords(rootPath);
      await get().refreshManagedProjects();
      if (wasActive) {
        await get().openSample(true);
      }
      set({ statusMessage: "내장 보관함에서 프로젝트를 삭제했습니다." });
      return true;
    } catch (e) {
      get().pushLog("stderr", errorText(e));
      return true;
    }
  },

  createNewScript: async (relPath: string, initialContent: string, outcome = {}) => {
    const idx = get().projectIndex;
    outcome.status = "cancelled";
    if (!idx) return false;
    const first = await settleDirtyScript("새 파일을 생성할까요?");
    if (!first.ok) return false;
    try {
      const created = await api.createScriptFile(idx.root_path, relPath, initialContent);
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      const nextIdx = await rescanProject(idx.root_path);
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      set((s) => ({
        projectIndex: nextIdx ?? s.projectIndex,
        allScriptContents: { ...s.allScriptContents, [created.rel_path]: created.content },
        sidebarArrival: {
          token: ++nextSidebarArrivalToken,
          kind: "file",
          keys: [created.rel_path],
          at: Date.now(),
        },
        statusMessage: `새 파일 생성됨: ${created.rel_path}`,
      }));
      outcome.status = "created";
      if ((await settleDirtyScript("새 파일을 열까요?", first.discarded)).ok) {
        await get().openFile(created.rel_path, 1, true);
      }
      await get().refreshGraph();
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (outcome.status !== "created") {
        outcome.status = "failed";
        outcome.error = msg;
      }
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

  previewAssetMoveReferences: async (fromRel) => {
    const idx = get().projectIndex;
    if (!idx) return { refs: [], unread: [], sources: {} };
    const rel = fromRel.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    const { sources, unread } = await readAllSources(idx.root_path);
    return { refs: findAssetPathReferences(sources, rel, assetPaths(idx)), unread, sources };
  },

  moveAssetFile: async (kind, fromRel, targetFolder, opts) => {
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
        if (opts?.updateReferences) {
          const done = await updateAssetPathReferences(idx.root_path, res.from, res.to, assetPaths(idx));
          if (get().projectIndex?.root_path !== idx.root_path) return res.to;
          if (done.files > 0) await get().refreshProjectIndex();
          if (done.count > 0 || done.failed.length > 0) {
            set({
              statusMessage: [
                `이동됨: ${res.to}`,
                done.count > 0 ? `경로 참조 ${done.count}곳 수정` : "",
                done.unsaved ? "편집 중인 파일은 저장해야 반영됩니다" : "",
                done.failed.length > 0 ? `수정하지 못한 파일: ${done.failed.join(", ")}` : "",
              ]
                .filter(Boolean)
                .join(" · "),
            });
          }
        }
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
      // 저장된 줄 번호는 낡았을 수 있으므로 현재 소스에서 같은 변수의 정의만 찾는다.
      const locate = (blocks: ScriptBlock[]): ScriptBlock | null => {
        const same = blocks.filter(
          (b) => b.kind.type === "define_character" && b.kind.var_name === orig.var_name,
        );
        const found = same.find((b) => b.start_line === orig.line) ?? same[0] ?? null;
        if (!found) {
          set({
            statusMessage: `캐릭터 정의 수정 실패: ${orig.file}에서 define ${orig.var_name} 정의를 찾을 수 없습니다.`,
          });
        }
        return found;
      };
      if (orig.file === activeFile) {
        const source = get().content;
        const liveBlock = locate(await api.parseScriptContent(source));
        if (!liveBlock) return false;
        if (get().activeFile !== activeFile || get().content !== source) {
          set({ statusMessage: "스크립트가 바뀌어 캐릭터 정의를 수정하지 않았습니다. 다시 시도하세요." });
          return false;
        }
        updatedLine = liveBlock.start_line;
        const ok = await get().applyEdit(
          makePatch(liveBlock.start_line, liveBlock.end_line),
          get().cursorLine,
        );
        if (!ok) return false;
      } else {
        const filePayload = await api.readScriptFile(projectIndex.root_path, orig.file);
        if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
        if (filePayload.encoding_warning) {
          set({ statusMessage: `수정 불가 (읽기 전용): ${orig.file} — 비-UTF-8 인코딩` });
          return false;
        }
        const liveBlock = locate(filePayload.blocks);
        if (!liveBlock) return false;
        updatedLine = liveBlock.start_line;
        const updated = await api.applyBlockEdit(
          orig.file,
          filePayload.content,
          makePatch(liveBlock.start_line, liveBlock.end_line),
        );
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
      // 옮긴 블록은 본문을 데려가거나 pass 줄을 남기므로 실제로 놓인 줄을 따라간다.
      const nextLine =
        patch.op === "move"
          ? moveResultLine(content, patch.src_start, patch.src_end, patch.target_after_line)
          : focusLine ?? curLine;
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
      const { projectIndex, activeFile, content, fileHasBom, fileLineEnding } = get();
      const expectedHash = expectedDiskHash(get());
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
      const forceSave = async (): Promise<boolean> => {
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
          return true;
        } catch (forceErr) {
          const errMsg = `저장 실패: ${String(forceErr)}`;
          get().pushLog("stderr", String(forceErr));
          set({ consoleOpen: true, statusMessage: errMsg });
          useUiOverlayStore.getState().announce(errMsg);
          return false;
        }
      };
      let savedOk = false;
      try {
        const saved = await api.saveScriptFile(root, activeFile, content, {
          lineEnding: fileLineEnding,
          hasBom: fileHasBom,
          expectedHash,
          force: false,
        });
        if (seq !== saveSeq || get().activeFile !== activeFile || get().projectIndex?.root_path !== root) {
          return false;
        }
        commitSavedState(saved);
        savedOk = true;
      } catch (e) {
        if (api.isExternalMissingError(e)) {
          const recreate = await confirmAction({
            title: "파일이 삭제됨",
            message: `‘${activeFile}’ 파일이 디스크에서 삭제되었거나 이름이 바뀌었습니다.\n현재 편집 내용으로 파일을 다시 만들까요? 이름만 바뀐 경우 같은 라벨이 두 파일에 생길 수 있습니다.`,
            confirmLabel: "다시 만들기",
            cancelLabel: "취소",
            danger: true,
          });
          if (seq !== saveSeq || get().activeFile !== activeFile || get().projectIndex?.root_path !== root) {
            return false;
          }
          if (!recreate) {
            const msg = "저장을 취소했습니다 (디스크에 파일이 없음)";
            set({ statusMessage: msg });
            useUiOverlayStore.getState().announce(msg);
            return false;
          }
          if (!(await forceSave())) return false;
          savedOk = true;
        } else if (api.isExternalConflictError(e)) {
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
            if (!(await forceSave())) return false;
            savedOk = true;
          } else if (choice === "discard") {
            if (!(await get().openFile(activeFile, get().cursorLine, true))) return false;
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
      resetGuiEditBurst();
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
        const nextIndex = withFileCharacters(get().projectIndex, activeFile, parseTarget);
        set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null, ...(nextIndex ? { projectIndex: nextIndex } : {}) });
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
      resetGuiEditBurst();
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
        const nextIndex = withFileCharacters(get().projectIndex, activeFile, parseTarget);
        set({ blocks, selectedBlockIndex: sel >= 0 ? sel : null, ...(nextIndex ? { projectIndex: nextIndex } : {}) });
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
    const nextIdx = await rescanProject(idx.root_path);
    if (nextIdx) set({ projectIndex: nextIdx });
  },

  setWorkspace: (tab) => {
    set({ activeWorkspace: tab, autoPlaying: false });
    if (tab === "graph") void get().refreshGraph();
  },
  setEditorMode: (mode) => set({ editorMode: mode }),
  setSidebarTab: (tab) => {
    set({ sidebarTab: tab });
    useLayoutStore.getState().ensurePaneVisible("sidebar");
  },
  triggerSidebarAction: (kind) => {
    const tab: SidebarTab =
      kind === "import-image" ? "images" : kind === "import-audio" ? "audio" : "files";
    set((s) => ({
      activeWorkspace: "editor",
      sidebarTab: tab,
      sidebarActionRequest: { kind, token: (s.sidebarActionRequest?.token ?? 0) + 1 },
    }));
    useLayoutStore.getState().ensurePaneVisible("sidebar");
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
    try {
      const saved = await api.saveSettings(s);
      set({ settings: saved, statusMessage: "설정이 저장되었습니다." });
    } catch (e) {
      set({ statusMessage: `설정 저장 실패: ${errorText(e)}` });
      throw e;
    }
  },

  toggleRustAccel: async () => {
    const next = { ...get().settings, rust_accel_enabled: !get().settings.rust_accel_enabled };
    try {
      const saved = await api.saveSettings(next);
      set({
        settings: saved,
        statusMessage: saved.rust_accel_enabled
          ? "Rust 가속 활성화 (RENPY_RUST_DISABLE=0)"
          : "순정 모드로 전환 (RENPY_RUST_DISABLE=1)",
      });
    } catch (e) {
      set({ statusMessage: `설정 저장 실패: ${errorText(e)}` });
    }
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
    const wasRunning = get().running;
    set({ running: true, exportRunning: true, exportArtifacts: [], exportLastResult: null });
    try {
      await api.exportRenpyGame(req);
      set({ statusMessage: "게임 배포판 빌드를 시작했습니다…" });
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({
        // 요청이 거부되면 실행 중이던 게임은 그대로 돌고 있다. 그 사이 끝났으면 이미 false다.
        running: wasRunning && get().running,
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

  ensureTargetsClean: async (paths) => {
    const { activeFile, dirty } = get();
    if (!dirty || !activeFile || !paths.includes(activeFile)) return true;
    const ok = await confirmAction({
      title: "저장하지 않은 스크립트",
      message: `이 작업은 편집 중인 ‘${activeFile}’ 파일을 고쳐 씁니다.\n변경 사항을 먼저 저장하고 계속할까요?`,
      confirmLabel: "저장 후 계속",
      cancelLabel: "취소",
    });
    if (!ok || get().activeFile !== activeFile) return false;
    if (!get().dirty) return true;
    return (await get().saveActiveFile()) && !get().dirty;
  },

  reloadConfigFilesIfOpen: async () => {
    const projectIndex = get().projectIndex;
    if (!projectIndex) return;
    const root = projectIndex.root_path;
    for (const rel of ["options.rpy", "gui.rpy", GUI_STYLES_FILE]) {
      if (rel === GUI_STYLES_FILE && get().activeFile !== rel && !(rel in get().allScriptContents)) continue;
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
                  // 옛 내용으로 되돌린 뒤 저장해 방금 쓴 변경을 지우는 일을 막는다.
                  ...(f.content !== s.content ? { undoStack: [], redoStack: [], selectionRestore: null } : {}),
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
    const { cursorLine, content, activeFile, allScriptContents } = get();
    const place = activeFile
      ? placeSnippet(content, cursorLine, snippet, { ...allScriptContents, [activeFile]: content })
      : null;
    if (!place) {
      const msg = activeFile
        ? "현재 커서 위치에는 장면 코드를 넣을 수 없습니다. 라벨 안쪽 줄로 커서를 옮긴 뒤 다시 시도하세요."
        : "코드를 넣을 스크립트 파일을 먼저 여세요.";
      set({ statusMessage: msg });
      useUiOverlayStore.getState().announce(msg);
      return;
    }
    const ok = await get().applyEdit(
      { op: "insert_after", after_line: place.afterLine, text: place.text },
      place.focusLine,
    );
    if (!ok) return;
    set({
      activeWorkspace: "editor",
      statusMessage:
        place.where === "top"
          ? "학습 예시 코드가 파일 위쪽 선언부에 삽입되었습니다."
          : place.where === "end"
            ? "학습 예시 라벨이 파일 끝에 삽입되었습니다."
            : `학습 예시 코드가 ${place.focusLine}번째 줄에 삽입되었습니다.`,
    });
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
      let external: ExternalGuiMerge | null = null;
      let lastApplied: Record<string, string> | null = null;
      let onDisk: GuiThemeSpec["sourceDefines"];
      if (loaded.saved_design_json) {
        try {
          const { studioApplied, ...parsed } = JSON.parse(loaded.saved_design_json);
          applied = studioApplied ?? {};
          const hydrated = hydrateGuiSpecFromRpy(loaded.gui_rpy_content);
          onDisk = hydrated.sourceDefines;
          const checked = sanitizeGuiSpec({ ...hydrated, ...parsed });
          spec = checked ?? hydrated;
          if (checked) {
            spec.sourceDefines = pickSourceDefines(parsed.sourceDefines);
            lastApplied = lastAppliedDefines(applied, spec);
          }
        } catch {
          spec = hydrateGuiSpecFromRpy(loaded.gui_rpy_content);
        }
      } else {
        spec = hydrateGuiSpecFromRpy(loaded.gui_rpy_content);
      }
      if (loaded.resolution_width >= 320 && loaded.resolution_height >= 240) {
        spec.resolution = { width: loaded.resolution_width, height: loaded.resolution_height };
      }
      if (lastApplied) {
        external = mergeExternalGuiEdits(spec, loaded.gui_rpy_content, lastApplied);
        spec = { ...external.spec };
      }
      if (onDisk) {
        // 저장본에 든 옛 gui.rpy 값이 아니라 방금 읽은 값을 기준으로 삼는다.
        const saved = spec.sourceDefines ?? {};
        spec.sourceDefines = Object.fromEntries(
          Object.entries(onDisk).map(([key, d]) => [key, saved[key]?.rhs === d.rhs ? saved[key] : d]),
        );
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
      const installed = await initBench(
        idx.root_path,
        spec,
        applied,
        lastApplied ? { guiRpy: loaded.gui_rpy_content, lastApplied } : undefined,
      );
      if (seq !== guiLoadSeq || get().projectIndex?.root_path !== idx.root_path) return;
      external = installed ?? external;
      if (external && external.merged.length + external.skipped.length > 0) {
        const list = (keys: string[]) =>
          keys.slice(0, 3).join(", ") + (keys.length > 3 ? ` 외 ${keys.length - 3}개` : "");
        const msg = [
          external.merged.length ? `gui.rpy에서 직접 바꾼 값을 시안에 반영했습니다: ${list(external.merged)}` : "",
          external.skipped.length
            ? `시안에 반영하지 못한 gui.rpy 값은 다시 적용하면 덮어씁니다: ${list(external.skipped)}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ");
        set({ statusMessage: msg });
        get().pushLog("system", `[화면 디자인] ${msg}`);
      }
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
    // 색상 드래그나 텍스트 입력처럼 같은 값만 잇달아 바꾸면 실행 취소 한 단계로 묶는다.
    const paths = cssOverride ? [] : changedSpecPaths(get().activeGuiDesign, spec);
    const key = paths.length > 0 && paths.length <= 6 ? paths.join("|") : "";
    const now = Date.now();
    const coalesce =
      key !== "" &&
      lastGuiSpecEdit?.key === key &&
      now - lastGuiSpecEdit.at < UNDO_COALESCE_MS &&
      get().guiPast.length > 0;
    lastGuiSpecEdit = key && !continuing ? { key, at: now } : null;
    lastGuiCssEditAt = 0;
    set({
      activeGuiDesign: spec,
      guiPast: continuing || coalesce ? get().guiPast : [...get().guiPast.slice(-29), guiSnapshot(get())],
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
    lastGuiSpecEdit = null;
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
      const targets = [
        ...(opts.patchGuiRpy ? ["gui.rpy"] : []),
        ...(opts.writeStylesRpy ? [GUI_STYLES_FILE] : []),
      ];
      if (!(await get().ensureTargetsClean(targets))) {
        set({ statusMessage: "편집 중인 스크립트를 저장하지 않아 GUI 적용을 중단했습니다." });
        return false;
      }
      if (!await saveDraft()) {
        set({ statusMessage: useBench.getState().error || "시안 저장에 실패했습니다." });
        return false;
      }
      if (get().projectIndex?.root_path !== projectIndex.root_path) return false;
      const { revision, applied } = useBench.getState();
      const studioApplied = { ...applied };
      const hasGuiRpy = opts.patchGuiRpy && projectIndex.scripts.some((x) => x.rel_path === "gui.rpy");
      const guiRpy = hasGuiRpy ? (await api.readScriptFile(projectIndex.root_path, "gui.rpy")).content : "";
      const defines = definesToApply(activeGuiDesign, guiRpy, applied);
      if (hasGuiRpy) {
        studioApplied.variables = revision;
        studioApplied.defines = JSON.stringify(Object.fromEntries(defines.map((d) => [d.key, d.rhs])));
      }
      if (opts.writePngAssets) studioApplied.images = revision;
      if (opts.writeStylesRpy) studioApplied.styles = revision;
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
      if (!(await get().ensureTargetsClean(["gui.rpy", GUI_STYLES_FILE]))) {
        set({ statusMessage: "편집 중인 스크립트를 저장하지 않아 원본 복원을 중단했습니다." });
        return false;
      }
      const restored = await api.restoreProjectGuiBackup(idx.root_path);
      if (get().projectIndex?.root_path !== idx.root_path) return false;
      if (restored.some((x) => x.includes(GUI_STYLES_FILE) && x.endsWith("(삭제)"))) {
        // 복원하면서 삭제된 스타일 파일을 열어 둔 채 다시 저장하지 않게 닫는다.
        set((s) => {
          const { [GUI_STYLES_FILE]: _removed, ...rest } = s.allScriptContents;
          return {
            allScriptContents: rest,
            ...(s.activeFile === GUI_STYLES_FILE && !s.dirty
              ? {
                  activeFile: null,
                  content: "",
                  savedContent: "",
                  blocks: [],
                  fileDiskHash: null,
                  undoStack: [],
                  redoStack: [],
                  selectedBlockIndex: null,
                }
              : {}),
          };
        });
      }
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

/** 저장하지 않은 스크립트 버퍼를 복구본으로 즉시 기록한다. 기록할 것이 없거나 실패하면 false. */
export function flushScriptRecovery(): boolean {
  clearTimeout(scriptRecoveryTimer);
  const s = useEditorStore.getState();
  if (!s.dirty || !s.activeFile || !s.projectIndex || s.encodingWarning) return false;
  const ok = saveLiveScriptRecord(s.projectIndex.root_path, {
    path: s.activeFile,
    content: s.content,
    baseHash: expectedDiskHash(s),
    hasBom: s.fileHasBom,
    lineEnding: s.fileLineEnding,
    cursorLine: s.cursorLine,
  });
  if (!ok && !scriptRecoveryWarned) {
    scriptRecoveryWarned = true;
    s.pushLog("stderr", "저장하지 않은 스크립트의 복구본을 기록하지 못했습니다. 저장 공간을 확인하고 자주 저장하세요.");
  }
  return ok;
}

/** 사용자가 변경 사항을 버리고 종료할 때 현재 버퍼의 복구본을 지운다. */
export function discardScriptRecovery(): void {
  clearTimeout(scriptRecoveryTimer);
  const { projectIndex, activeFile } = useEditorStore.getState();
  if (projectIndex && activeFile) clearLiveScriptRecord(projectIndex.root_path, activeFile);
}

useEditorStore.subscribe((s, prev) => {
  if (s.content === prev.content && s.dirty === prev.dirty && s.activeFile === prev.activeFile &&
    s.fileDiskHash === prev.fileDiskHash && s.projectIndex?.root_path === prev.projectIndex?.root_path) return;
  const sameFile = s.activeFile === prev.activeFile && s.projectIndex?.root_path === prev.projectIndex?.root_path;
  // 저장했거나, 버리기로 했거나, 원래 내용으로 되돌린 경우
  if (prev.dirty && prev.activeFile && prev.projectIndex && (!s.dirty || !sameFile)) {
    clearTimeout(scriptRecoveryTimer);
    clearLiveScriptRecord(prev.projectIndex.root_path, prev.activeFile);
  }
  if (s.dirty) {
    clearTimeout(scriptRecoveryTimer);
    scriptRecoveryTimer = setTimeout(flushScriptRecovery, SCRIPT_RECOVERY_DELAY_MS);
  }
});
