import type { SilkIconName } from "../components/SilkIcon";
import { ALL_DOCK_PANES, type DockPaneId, PANE_META } from "./dockLayout";
import { BUILTIN_PRESETS, type CustomLayoutPreset } from "./dockPresets";
import { UI_THEMES, type UiThemeId } from "./themes";

export type ActivePaletteMode = "commands" | "files" | "line";

export interface PaletteParsedQuery {
  mode: ActivePaletteMode;
  term: string;
}

export function parsePaletteQuery(raw: string, defaultMode: ActivePaletteMode): PaletteParsedQuery {
  const trimmedStart = raw.trimStart();
  if (trimmedStart.startsWith(">")) {
    return { mode: "commands", term: trimmedStart.slice(1).trim() };
  }
  if (trimmedStart.startsWith(":")) {
    return { mode: "line", term: trimmedStart.slice(1).trim() };
  }
  return { mode: defaultMode, term: raw.trim() };
}

/** Lightweight deterministic scoring: exact > prefix > substring > subsequence > -1 */
export function scoreMatch(rawQuery: string, rawTarget: string): number {
  const q = rawQuery.trim().toLowerCase();
  const t = rawTarget.toLowerCase();
  if (!q) return 1;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - Math.min(200, t.length - q.length);
  const subIdx = t.indexOf(q);
  if (subIdx >= 0) return 500 - Math.min(200, subIdx);

  let qi = 0;
  let gapPenalty = 0;
  let lastIdx = -1;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      if (lastIdx >= 0) gapPenalty += ti - lastIdx - 1;
      lastIdx = ti;
      qi += 1;
    }
  }
  if (qi === q.length) {
    return Math.max(10, 200 - gapPenalty);
  }
  return -1;
}

export interface EditorCommand {
  id: string;
  category: string;
  label: string;
  shortcut?: string;
  icon: SilkIconName;
  keywords?: string;
  run: () => void;
}

export interface CommandDeps {
  hasProject: boolean;
  hasActiveFile: boolean;
  running: boolean;
  /** Android: hide commands that need the desktop engine or a folder picker. */
  isMobile?: boolean;
  customPresets: CustomLayoutPreset[];
  activePane: DockPaneId;
  saveActiveFile: () => void;
  newProject: () => void;
  openProjectHub: () => void;
  openProjectSettings: () => void;
  openExportGame: () => void;
  openExportZip: () => void;
  newScriptFile: () => void;
  newTranslationFile: () => void;
  importImages: () => void;
  importAudio: () => void;
  openFolder: () => void;
  openSample: () => void;
  undo: () => void;
  redo: () => void;
  runGame: () => void;
  stopGame: () => void;
  lintGame: () => void;
  toggleRustAccel: () => void;
  setWorkspace: (w: "editor" | "graph" | "gui" | "learn") => void;
  activeWorkspace?: "editor" | "graph" | "gui" | "learn";
  setEditorMode: (m: "split" | "blocks" | "code") => void;
  togglePane: (pane: DockPaneId) => void;
  toggleMaximizeActive: () => void;
  applyPreset: (id: string) => void;
  resetLayout: () => void;
  scaleUp: () => void;
  scaleDown: () => void;
  scaleReset: () => void;
  findInCode: () => void;
  replaceInCode: () => void;
  openGoToLine: () => void;
  openSettings: (tab?: "theme" | "layout" | "engine") => void;
  toggleLightDark: () => void;
  setUiTheme: (id: UiThemeId) => void;
}

const DESKTOP_ONLY_COMMANDS = new Set([
  "export.game", "file.open", "run.start", "run.lint", "run.rust", "settings.engine", "pane.toggle.console",
]);

export function buildCommandRegistry(deps: CommandDeps): EditorCommand[] {
  const cmds: EditorCommand[] = [
    { id: "file.projectHub", category: "프로젝트", label: "프로젝트 보관함 열기 (ZIP 가져오기/관리)...", shortcut: "Ctrl+Shift+O", icon: "folder_explore", keywords: "project hub zip import backup 보관함 동기화", run: deps.openProjectHub },
    { id: "file.newProject", category: "프로젝트", label: "새 Ren'Py 프로젝트 만들기...", shortcut: "Ctrl+Shift+N", icon: "folder_palette", keywords: "new project create wizard 새 프로젝트", run: deps.newProject },
    { id: "file.projectSettings", category: "프로젝트", label: "프로젝트 설정 (options.rpy / gui.rpy)...", icon: "cog", keywords: "project settings options build.name 프로젝트 설정", run: deps.openProjectSettings },
    { id: "export.game", category: "내보내기", label: "게임으로 내보내기 (배포판 빌드)...", shortcut: "Ctrl+Shift+E", icon: "folder_go", keywords: "export build distribute exe pc mac linux web android 내보내기 빌드", run: deps.openExportGame },
    { id: "export.zip", category: "내보내기", label: "프로젝트 소스 ZIP 내보내기...", shortcut: deps.isMobile ? "Ctrl+Shift+E" : undefined, icon: "disk", keywords: "export zip backup source archive 압축", run: deps.openExportZip },
    { id: "file.newScript", category: "파일", label: "새 스크립트 파일 생성 (.rpy)...", icon: "note_add", keywords: "new script create rpy", run: deps.newScriptFile },
    { id: "file.newTranslation", category: "파일", label: "새 번역 파일 생성 (tl/)...", icon: "translate", keywords: "new translation tl korean", run: deps.newTranslationFile },
    { id: "asset.importImages", category: "에셋", label: "이미지 파일 추가 (images/)...", icon: "add_photo", keywords: "import image upload png jpg", run: deps.importImages },
    { id: "asset.importAudio", category: "에셋", label: "오디오 파일 추가 (audio/)...", icon: "audio_add", keywords: "import audio music sfx ogg opus", run: deps.importAudio },
    { id: "file.save", category: "파일", label: deps.activeWorkspace === "gui" ? "작업본 저장" : "현재 스크립트 저장", shortcut: "Ctrl+S", icon: "disk", keywords: "save 저장 내보내기", run: deps.saveActiveFile },
    { id: "file.open", category: "파일", label: "프로젝트 폴더 열기...", shortcut: "Ctrl+O", icon: "folder_explore", keywords: "open project folder", run: deps.openFolder },
    { id: "file.sample", category: "파일", label: "공식 예제(The Question) 열기", icon: "book_open", keywords: "sample example question", run: deps.openSample },
    { id: "edit.undo", category: "편집", label: "실행 취소", shortcut: "Ctrl+Z", icon: "arrow_undo", keywords: "undo", run: deps.undo },
    { id: "edit.redo", category: "편집", label: "다시 실행", shortcut: "Ctrl+Y", icon: "arrow_redo", keywords: "redo", run: deps.redo },
    { id: "code.find", category: "코드", label: "코드에서 찾기", shortcut: "Ctrl+F", icon: "find", keywords: "search find", run: deps.findInCode },
    { id: "code.replace", category: "코드", label: "코드에서 찾기 및 바꾸기", shortcut: "Ctrl+H", icon: "page_code", keywords: "replace", run: deps.replaceInCode },
    { id: "code.goto", category: "이동", label: "줄 번호로 이동...", shortcut: "Ctrl+G", icon: "bullet_go", keywords: "goto line jump", run: deps.openGoToLine },
    {
      id: "run.start",
      category: "실행",
      label: deps.running ? "실행 중인 게임 중지" : "Ren'Py 프로젝트 실행",
      shortcut: deps.running ? "Shift+F5" : "F5",
      icon: deps.running ? "control_stop_blue" : "control_play_blue",
      keywords: "run start stop play launch",
      run: deps.running ? deps.stopGame : deps.runGame,
    },
    { id: "run.lint", category: "실행", label: "Ren'Py 문법 검사 (Lint)", shortcut: "Ctrl+Shift+L", icon: "shield", keywords: "lint check syntax", run: deps.lintGame },
    { id: "run.rust", category: "엔진", label: "Rust 로딩 가속 켜기/끄기", icon: "lightning", keywords: "rust accel simd disable", run: deps.toggleRustAccel },
    { id: "ws.editor", category: "작업 공간", label: "시나리오 열기", shortcut: "Ctrl+1", icon: "application_split", keywords: "editor hybrid 편집 하이브리드", run: () => deps.setWorkspace("editor") },
    { id: "ws.graph", category: "작업 공간", label: "분기 열기", shortcut: "Ctrl+2", icon: "chart_organisation", keywords: "flowchart graph branch 플로우차트", run: () => deps.setWorkspace("graph") },
    { id: "ws.gui", category: "작업 공간", label: "에셋 열기", shortcut: "Ctrl+3", icon: "layout", keywords: "화면 제작 이미지 오디오 gui design css skin theme 9-slice svg 디자인 스킨 대사창", run: () => deps.setWorkspace("gui") },
    { id: "ws.learn", category: "작업 공간", label: "학습 열기", shortcut: "Ctrl+4", icon: "help", keywords: "learn guide tutorial help", run: () => deps.setWorkspace("learn") },
    { id: "mode.split", category: "레이아웃", label: "편집 모드: 분할 (블록 + 코드)", shortcut: "Alt+1", icon: "application_view_columns", keywords: "split mode", run: () => deps.setEditorMode("split") },
    { id: "mode.blocks", category: "레이아웃", label: "편집 모드: 시나리오 블록만", shortcut: "Alt+2", icon: "application_view_list", keywords: "blocks only", run: () => deps.setEditorMode("blocks") },
    { id: "mode.code", category: "레이아웃", label: "편집 모드: 코드 편집기만", shortcut: "Alt+3", icon: "page_code", keywords: "code only", run: () => deps.setEditorMode("code") },
    { id: "pane.maximize", category: "레이아웃", label: `현재 창 최대화 / 복원 (${PANE_META[deps.activePane].title})`, shortcut: "Ctrl+Shift+M", icon: "application_side_expand", keywords: "maximize restore pane focus", run: deps.toggleMaximizeActive },
    { id: "panel.reset", category: "레이아웃", label: "기본 레이아웃 복원", icon: "arrow_refresh", keywords: "reset layout splitter default", run: deps.resetLayout },
    { id: "scale.up", category: "배율", label: "UI 배율 확대 (+10%)", shortcut: "Ctrl+=", icon: "zoom_in", keywords: "zoom scale bigger ui", run: deps.scaleUp },
    { id: "scale.down", category: "배율", label: "UI 배율 축소 (-10%)", shortcut: "Ctrl+-", icon: "zoom_out", keywords: "zoom scale smaller ui", run: deps.scaleDown },
    { id: "scale.reset", category: "배율", label: "UI 배율 초기화 (100%)", shortcut: "Ctrl+0", icon: "zoom", keywords: "zoom scale reset 100", run: deps.scaleReset },
    { id: "settings.theme", category: "설정", label: "앱 테마 열기...", shortcut: "Ctrl+,", icon: "color_wheel", keywords: "theme skin color settings", run: () => deps.openSettings("theme") },
    { id: "settings.layout", category: "설정", label: "작업 공간 배치 / UI 배율 설정...", icon: "layout", keywords: "layout scale preset dock settings", run: () => deps.openSettings("layout") },
    { id: "settings.engine", category: "설정", label: "엔진 연결 설정 열기...", icon: "cog", keywords: "engine sdk path settings", run: () => deps.openSettings("engine") },
    { id: "theme.toggle", category: "앱 테마", label: "라이트 / 다크 테마 전환", icon: "contrast", keywords: "dark light mode toggle primer spectrum theme", run: deps.toggleLightDark },
  ];

  for (const p of BUILTIN_PRESETS) {
    cmds.push({
      id: `preset.${p.id}`,
      category: "프리셋",
      label: `레이아웃: ${p.name}`,
      icon: "layout",
      keywords: `preset layout ${p.shortName} ${p.description}`,
      run: () => {
        deps.setWorkspace("editor");
        deps.applyPreset(p.id);
      },
    });
  }

  for (const cp of deps.customPresets) {
    cmds.push({
      id: `custom-preset.${cp.id}`,
      category: "내 프리셋",
      label: `내 프리셋: ${cp.name} (${Math.round(cp.uiScale * 100)}%)`,
      icon: "layout",
      keywords: `custom preset ${cp.name}`,
      run: () => {
        deps.setWorkspace("editor");
        deps.applyPreset(cp.id);
      },
    });
  }

  const previousNames: Partial<Record<DockPaneId, string>> = {
    preview: "프리뷰", inspector: "인스펙터", code: "코드 에디터",
  };
  for (const paneId of ALL_DOCK_PANES) {
    const shortcutMap: Partial<Record<DockPaneId, string>> = {
      sidebar: "Ctrl+B",
      inspector: "Ctrl+Alt+B",
      preview: "Ctrl+Alt+P",
      console: "Ctrl+J",
    };
    cmds.push({
      id: `pane.toggle.${paneId}`,
      category: "창",
      label: `${PANE_META[paneId].title} 열기/닫기`,
      shortcut: shortcutMap[paneId],
      icon: PANE_META[paneId].icon,
      keywords: `toggle pane ${paneId} 창 ${previousNames[paneId] ?? ""}`,
      run: () => deps.togglePane(paneId),
    });
  }

  for (const t of UI_THEMES) {
    cmds.push({
      id: `theme.set.${t.id}`,
      category: "앱 테마",
      label: `앱 테마: ${t.name}`,
      icon: "color_wheel",
      keywords: `${t.shortName} ${t.library} ${t.isDark ? "dark 다크" : "light 라이트"} theme`,
      run: () => deps.setUiTheme(t.id),
    });
  }

  return deps.isMobile ? cmds.filter((c) => !DESKTOP_ONLY_COMMANDS.has(c.id)) : cmds;
}
