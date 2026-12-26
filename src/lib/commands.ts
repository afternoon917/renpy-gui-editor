import type { SilkIconName } from "../components/SilkIcon";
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

  // Ordered character subsequence match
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
  saveActiveFile: () => void;
  openFolder: () => void;
  openSample: () => void;
  undo: () => void;
  redo: () => void;
  runGame: () => void;
  stopGame: () => void;
  lintGame: () => void;
  toggleRustAccel: () => void;
  setWorkspace: (w: "editor" | "graph" | "learn") => void;
  setEditorMode: (m: "split" | "blocks" | "code") => void;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  togglePreview: () => void;
  toggleConsole: () => void;
  resetLayout: () => void;
  findInCode: () => void;
  replaceInCode: () => void;
  openGoToLine: () => void;
  openSettings: (tab?: "theme" | "engine") => void;
  toggleLightDark: () => void;
  setUiTheme: (id: UiThemeId) => void;
}

export function buildCommandRegistry(deps: CommandDeps): EditorCommand[] {
  const cmds: EditorCommand[] = [
    {
      id: "file.save",
      category: "파일",
      label: "현재 스크립트 저장",
      shortcut: "Ctrl+S",
      icon: "disk",
      keywords: "save",
      run: deps.saveActiveFile,
    },
    {
      id: "file.open",
      category: "파일",
      label: "프로젝트 폴더 열기...",
      shortcut: "Ctrl+O",
      icon: "folder_explore",
      keywords: "open project folder",
      run: deps.openFolder,
    },
    {
      id: "file.sample",
      category: "파일",
      label: "공식 예제(The Question) 열기",
      icon: "book_open",
      keywords: "sample example question",
      run: deps.openSample,
    },
    {
      id: "edit.undo",
      category: "편집",
      label: "실행 취소",
      shortcut: "Ctrl+Z",
      icon: "arrow_undo",
      keywords: "undo",
      run: deps.undo,
    },
    {
      id: "edit.redo",
      category: "편집",
      label: "다시 실행",
      shortcut: "Ctrl+Y",
      icon: "arrow_redo",
      keywords: "redo",
      run: deps.redo,
    },
    {
      id: "code.find",
      category: "코드",
      label: "코드에서 찾기",
      shortcut: "Ctrl+F",
      icon: "find",
      keywords: "search find",
      run: deps.findInCode,
    },
    {
      id: "code.replace",
      category: "코드",
      label: "코드에서 찾기 및 바꾸기",
      shortcut: "Ctrl+H",
      icon: "page_code",
      keywords: "replace",
      run: deps.replaceInCode,
    },
    {
      id: "code.goto",
      category: "이동",
      label: "줄 번호로 이동...",
      shortcut: "Ctrl+G",
      icon: "bullet_go",
      keywords: "goto line jump",
      run: deps.openGoToLine,
    },
    {
      id: "run.start",
      category: "실행",
      label: deps.running ? "실행 중인 게임 중지" : "Ren'Py 프로젝트 실행",
      shortcut: deps.running ? "Shift+F5" : "F5",
      icon: deps.running ? "control_stop_blue" : "control_play_blue",
      keywords: "run start stop play launch",
      run: deps.running ? deps.stopGame : deps.runGame,
    },
    {
      id: "run.lint",
      category: "실행",
      label: "Ren'Py 문법 검사 (Lint)",
      shortcut: "Ctrl+Shift+L",
      icon: "shield",
      keywords: "lint check syntax",
      run: deps.lintGame,
    },
    {
      id: "run.rust",
      category: "엔진",
      label: "Rust 로딩 가속 토글",
      icon: "lightning",
      keywords: "rust accel simd disable",
      run: deps.toggleRustAccel,
    },
    {
      id: "ws.editor",
      category: "작업 공간",
      label: "하이브리드 편집 열기",
      shortcut: "Ctrl+1",
      icon: "application_split",
      keywords: "editor hybrid",
      run: () => deps.setWorkspace("editor"),
    },
    {
      id: "ws.graph",
      category: "작업 공간",
      label: "분기 플로우차트 열기",
      shortcut: "Ctrl+2",
      icon: "chart_organisation",
      keywords: "flowchart graph branch",
      run: () => deps.setWorkspace("graph"),
    },
    {
      id: "ws.learn",
      category: "작업 공간",
      label: "초보자 학습 가이드 열기",
      shortcut: "Ctrl+3",
      icon: "help",
      keywords: "learn guide tutorial help",
      run: () => deps.setWorkspace("learn"),
    },
    {
      id: "mode.split",
      category: "레이아웃",
      label: "편집 모드: 분할 (블록 + 코드)",
      shortcut: "Alt+1",
      icon: "application_view_columns",
      keywords: "split mode",
      run: () => deps.setEditorMode("split"),
    },
    {
      id: "mode.blocks",
      category: "레이아웃",
      label: "편집 모드: 시나리오 블록만",
      shortcut: "Alt+2",
      icon: "application_view_list",
      keywords: "blocks only",
      run: () => deps.setEditorMode("blocks"),
    },
    {
      id: "mode.code",
      category: "레이아웃",
      label: "편집 모드: 코드 에디터만",
      shortcut: "Alt+3",
      icon: "page_code",
      keywords: "code only",
      run: () => deps.setEditorMode("code"),
    },
    {
      id: "panel.sidebar",
      category: "레이아웃",
      label: "좌측 탐색기 패널 토글",
      shortcut: "Ctrl+B",
      icon: "application_side_expand",
      keywords: "sidebar explorer toggle",
      run: deps.toggleSidebar,
    },
    {
      id: "panel.inspector",
      category: "레이아웃",
      label: "우측 속성 인스펙터 토글",
      shortcut: "Ctrl+Alt+B",
      icon: "application_side_contract",
      keywords: "inspector properties toggle",
      run: deps.toggleInspector,
    },
    {
      id: "panel.preview",
      category: "레이아웃",
      label: "16:9 장면 프리뷰 접기 / 펼치기",
      shortcut: "Ctrl+Alt+P",
      icon: "eye",
      keywords: "preview stage hide show",
      run: deps.togglePreview,
    },
    {
      id: "panel.console",
      category: "레이아웃",
      label: "하단 실행 콘솔 토글",
      shortcut: "Ctrl+J",
      icon: "application_xp_terminal",
      keywords: "console terminal log",
      run: deps.toggleConsole,
    },
    {
      id: "panel.reset",
      category: "레이아웃",
      label: "패널 크기 및 레이아웃 초기화",
      icon: "layout",
      keywords: "reset layout splitter default",
      run: deps.resetLayout,
    },
    {
      id: "settings.theme",
      category: "설정",
      label: "테마 설정 열기...",
      shortcut: "Ctrl+,",
      icon: "color_wheel",
      keywords: "theme skin color settings",
      run: () => deps.openSettings("theme"),
    },
    {
      id: "settings.engine",
      category: "설정",
      label: "엔진 연결 설정 열기...",
      icon: "cog",
      keywords: "engine sdk path settings",
      run: () => deps.openSettings("engine"),
    },
    {
      id: "theme.toggle",
      category: "테마",
      label: "Blades 라이트 / 다크 빠르게 전환",
      icon: "contrast",
      keywords: "dark light mode toggle blades",
      run: deps.toggleLightDark,
    },
  ];

  for (const t of UI_THEMES) {
    cmds.push({
      id: `theme.set.${t.id}`,
      category: "테마",
      label: `테마: ${t.name}`,
      icon: "color_wheel",
      keywords: `${t.shortName} ${t.library} ${t.isDark ? "dark 다크" : "light 라이트"} theme`,
      run: () => deps.setUiTheme(t.id),
    });
  }

  return cmds;
}
