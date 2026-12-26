import { useRef } from "react";
import { computeRovingIndex, isImeComposing } from "../lib/a11y";
import * as api from "../lib/api";
import { getThemeMeta } from "../lib/themes";
import { useEditorStore, type WorkspaceTab } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";
import { MenuButton } from "./ui/MenuButton";

export function Toolbar() {
  const {
    projectIndex,
    activeFile,
    dirty,
    undoStack,
    redoStack,
    activeWorkspace,
    editorMode,
    running,
    settings,
    uiTheme,
    setWorkspace,
    setEditorMode,
    openSettings,
    toggleLightDark,
    openProjectPath,
    openSample,
    saveActiveFile,
    undo,
    redo,
    toggleRustAccel,
    runGame,
    lintGame,
    stopGame,
  } = useEditorStore();

  const { sidebarOpen, inspectorOpen, previewOpen, toggleSidebar, toggleInspector, togglePreview, resetLayout } =
    useLayoutStore();
  const openPalette = useUiOverlayStore((s) => s.openPalette);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const themeMeta = getThemeMeta(uiTheme);

  const handleOpenFolder = async () => {
    const selected = await api.pickProjectFolder();
    if (selected) {
      await openProjectPath(selected);
    } else if (!api.isTauri()) {
      await openSample();
    }
  };

  // Single tab-stop roving focus across horizontal toolbar controls (APG Toolbar Pattern)
  const onToolbarKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if ((e.target as HTMLElement)?.closest('[role="menu"]')) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;

    const container = toolbarRef.current;
    if (!container) return;
    const controls = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button:not([disabled]):not([data-toolbar-skip])"),
    ).filter((el) => el.getClientRects().length > 0);
    if (controls.length === 0) return;

    const currentIdx = controls.indexOf(document.activeElement as HTMLButtonElement);
    const nextIdx = computeRovingIndex(currentIdx >= 0 ? currentIdx : 0, controls.length, e.key, {
      orientation: "horizontal",
      wrap: true,
    });
    if (nextIdx === null) return;
    e.preventDefault();
    controls[nextIdx]?.focus();
  };

  const onWorkspaceTabKey = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (isImeComposing(e)) return;
    const tabs: WorkspaceTab[] = ["editor", "graph", "learn"];
    const next = computeRovingIndex(idx, tabs.length, e.key, { orientation: "horizontal", wrap: true });
    if (next !== null) {
      e.preventDefault();
      e.stopPropagation();
      setWorkspace(tabs[next]);
      const btn = toolbarRef.current?.querySelector<HTMLButtonElement>(`[data-ws-tab="${tabs[next]}"]`);
      btn?.focus();
    }
  };

  const fileMenuItems = [
    {
      id: "open-project",
      label: "프로젝트 폴더 열기...",
      shortcut: "Ctrl+O",
      icon: "folder_explore" as const,
      onSelect: () => void handleOpenFolder(),
    },
    {
      id: "open-sample",
      label: "공식 예제(The Question) 열기",
      icon: "book_open" as const,
      onSelect: () => void openSample(),
    },
    {
      id: "save-file",
      label: `현재 스크립트 저장${dirty ? "*" : ""}`,
      shortcut: "Ctrl+S",
      icon: "disk" as const,
      disabled: !activeFile,
      onSelect: () => void saveActiveFile(),
    },
    { type: "separator" as const },
    {
      id: "quick-open",
      label: "빠른 파일·라벨 이동...",
      shortcut: "Ctrl+P",
      icon: "find" as const,
      onSelect: () => openPalette("files"),
    },
    {
      id: "cmd-palette",
      label: "명령 팔레트...",
      shortcut: "Ctrl+K",
      icon: "keyboard" as const,
      onSelect: () => openPalette("commands"),
    },
    { type: "separator" as const },
    {
      id: "reset-layout",
      label: "패널 크기 및 레이아웃 초기화",
      icon: "layout" as const,
      onSelect: resetLayout,
    },
  ];

  const runMenuItems = [
    {
      id: "run-game",
      label: running ? "실행 중인 게임 중지" : "Ren'Py 프로젝트 실행",
      shortcut: running ? "Shift+F5" : "F5",
      icon: (running ? "control_stop_blue" : "control_play_blue") as "control_stop_blue" | "control_play_blue",
      disabled: !projectIndex,
      onSelect: () => void (running ? stopGame() : runGame()),
    },
    {
      id: "lint-game",
      label: "Ren'Py 문법 검사 (Lint)",
      shortcut: "Ctrl+Shift+L",
      icon: "shield" as const,
      disabled: !projectIndex || running,
      onSelect: () => void lintGame(),
    },
    { type: "separator" as const },
    {
      id: "toggle-rust",
      label: "Rust SIMD 로딩 가속",
      checked: settings.rust_accel_enabled,
      onSelect: () => void toggleRustAccel(),
    },
    {
      id: "open-engine-settings",
      label: "엔진 경로 설정...",
      icon: "cog" as const,
      onSelect: () => openSettings("engine"),
    },
  ];

  const workspaceItems: { id: WorkspaceTab; label: string; icon: "application_split" | "chart_organisation" | "help"; shortcut: string }[] = [
    { id: "editor", label: "편집", icon: "application_split", shortcut: "Ctrl+1" },
    { id: "graph", label: "플로우차트", icon: "chart_organisation", shortcut: "Ctrl+2" },
    { id: "learn", label: "학습", icon: "help", shortcut: "Ctrl+3" },
  ];

  return (
    <header
      className="shrink-0 win98-panel select-none border-b border-[var(--ui-border)]"
      data-pane-region="toolbar"
      aria-label="주 도구 모음"
    >
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="Ren'Py Studio 도구 모음"
        aria-orientation="horizontal"
        onKeyDown={onToolbarKeyDown}
        className="h-[36px] px-2 flex items-center justify-between gap-2 overflow-hidden"
      >
        {/* Left: App Badge + File Menu + Save + Undo/Redo + Breadcrumb */}
        <div className="flex items-center gap-1 min-w-0">
          <span className="hidden sm:inline-flex items-center gap-1 pr-1.5 mr-0.5 border-r border-[var(--ui-border)] font-bold text-[11.5px] text-[var(--ui-accent)] shrink-0">
            <SilkIcon name="script_code" size={14} />
            <span className="hidden xl:inline">Ren&apos;Py Studio</span>
          </span>

          <MenuButton
            label="파일"
            ariaLabel="파일 메뉴"
            title="파일 및 레이아웃 메뉴"
            icon="folder"
            items={fileMenuItems}
            className="win98-btn-compact !min-h-[24px] !px-2 shrink-0"
          />

          <button
            type="button"
            className={`win98-btn-compact !min-h-[24px] !px-2 shrink-0 ${dirty ? "win98-btn-primary" : ""}`}
            onClick={() => void saveActiveFile()}
            disabled={!activeFile}
            aria-label={dirty ? "저장 (변경사항 있음)" : "저장"}
            title="저장 (Ctrl+S)"
            data-pane-focus
          >
            <SilkIcon name="disk" size={13} />
            <span className="hidden md:inline">저장{dirty ? "*" : ""}</span>
          </button>

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5 shrink-0"
            onClick={undo}
            disabled={undoStack.length === 0}
            aria-label="실행 취소"
            title="실행 취소 (Ctrl+Z)"
          >
            <SilkIcon name="arrow_undo" size={13} />
          </button>
          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5 shrink-0"
            onClick={redo}
            disabled={redoStack.length === 0}
            aria-label="다시 실행"
            title="다시 실행 (Ctrl+Y)"
          >
            <SilkIcon name="arrow_redo" size={13} />
          </button>

          <button
            type="button"
            onClick={() => openPalette("files")}
            className="win98-plain-btn hidden lg:inline-flex items-center gap-1 ml-1 px-2 h-[22px] win98-inset text-[10.5px] font-mono text-[var(--ui-text)] max-w-[190px] truncate ui-row-hover"
            title="빠른 파일·라벨 이동 (Ctrl+P)"
          >
            <SilkIcon name="page_white_code" size={12} />
            <span className="truncate">
              {activeFile ? `${activeFile}${dirty ? "*" : ""}` : projectIndex?.name ?? "프로젝트 없음"}
            </span>
          </button>
        </div>

        {/* Center: Workspace Tabs */}
        <div role="tablist" aria-label="작업 공간" className="flex items-center gap-0.5 shrink-0">
          {workspaceItems.map((ws, idx) => {
            const active = activeWorkspace === ws.id;
            return (
              <button
                key={ws.id}
                type="button"
                role="tab"
                data-ws-tab={ws.id}
                aria-selected={active}
                title={`${ws.label} (${ws.shortcut})`}
                onClick={() => setWorkspace(ws.id)}
                onKeyDown={(e) => onWorkspaceTabKey(e, idx)}
                className={`win98-btn-compact !min-h-[24px] !px-2 ${active ? "is-active text-[var(--ui-accent)]" : ""}`}
              >
                <SilkIcon name={ws.icon} size={13} />
                <span>{ws.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Palette + Mode + Panel Toggles + Run Split-Control + Theme/Settings */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-2"
            onClick={() => openPalette("commands")}
            aria-label="명령 팔레트 열기"
            title="명령 팔레트 (Ctrl+K / Ctrl+Shift+P)"
          >
            <SilkIcon name="find" size={13} />
            <span className="hidden xl:inline text-[10.5px]">명령</span>
            <kbd className="ui-kbd hidden lg:inline px-1 py-0 text-[9px] font-mono leading-tight">Ctrl+K</kbd>
          </button>

          {activeWorkspace === "editor" && (
            <>
              <span className="hidden md:block w-px h-4 bg-[var(--ui-border-strong)] mx-0.5 opacity-50" />
              <div className="hidden md:flex items-center gap-0.5" role="group" aria-label="편집 모드">
                {(
                  [
                    ["split", "분할", "application_view_columns", "Alt+1"],
                    ["blocks", "블록", "application_view_list", "Alt+2"],
                    ["code", "코드", "page_code", "Alt+3"],
                  ] as const
                ).map(([m, label, icon, sc]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={editorMode === m}
                    className={`win98-btn-compact !min-h-[24px] !px-1.5 ${editorMode === m ? "is-active" : ""}`}
                    onClick={() => setEditorMode(m)}
                    title={`${label} 모드 (${sc})`}
                  >
                    <SilkIcon name={icon} size={13} />
                    <span className="hidden xl:inline">{label}</span>
                  </button>
                ))}
              </div>

              <div className="hidden sm:flex items-center gap-0.5" role="group" aria-label="패널 표시">
                <button
                  type="button"
                  aria-label="좌측 탐색기 패널 토글"
                  aria-pressed={sidebarOpen}
                  title="좌측 탐색기 토글 (Ctrl+B)"
                  onClick={toggleSidebar}
                  className={`win98-btn-compact !min-h-[24px] !px-1.5 ${sidebarOpen ? "is-active" : ""}`}
                >
                  <SilkIcon name="application_side_expand" size={13} />
                </button>
                <button
                  type="button"
                  aria-label="장면 프리뷰 토글"
                  aria-pressed={previewOpen}
                  title="16:9 장면 프리뷰 접기/펼치기 (Ctrl+Alt+P)"
                  onClick={togglePreview}
                  className={`win98-btn-compact !min-h-[24px] !px-1.5 ${previewOpen ? "is-active" : ""}`}
                >
                  <SilkIcon name="eye" size={13} />
                </button>
                <button
                  type="button"
                  aria-label="속성 인스펙터 패널 토글"
                  aria-pressed={inspectorOpen}
                  title="우측 속성 인스펙터 토글 (Ctrl+Alt+B)"
                  onClick={toggleInspector}
                  className={`win98-btn-compact !min-h-[24px] !px-1.5 ${inspectorOpen ? "is-active" : ""}`}
                >
                  <SilkIcon name="application_side_contract" size={13} />
                </button>
              </div>
            </>
          )}

          <span className="w-px h-4 bg-[var(--ui-border-strong)] mx-0.5 opacity-50" />

          {/* Run Split Control */}
          <div className="inline-flex items-center">
            {running ? (
              <button
                type="button"
                className="win98-btn-compact win98-btn-primary !min-h-[24px] !px-2 !rounded-r-none"
                onClick={() => void stopGame()}
                title="실행 중지 (Shift+F5)"
              >
                <SilkIcon name="control_stop_blue" size={13} />
                <span>중지</span>
              </button>
            ) : (
              <button
                type="button"
                className="win98-btn-compact win98-btn-primary !min-h-[24px] !px-2 !rounded-r-none"
                onClick={() => void runGame()}
                disabled={!projectIndex}
                title={
                  settings.rust_accel_enabled
                    ? "Ren'Py 실행 — Rust 가속 활성 (F5)"
                    : "Ren'Py 실행 — 순정 모드 (F5)"
                }
              >
                <SilkIcon name="control_play_blue" size={13} />
                <span>실행</span>
                {settings.rust_accel_enabled && <SilkIcon name="lightning" size={11} />}
              </button>
            )}
            <MenuButton
              ariaLabel="실행 및 Lint 옵션 메뉴"
              title="Lint / Rust 가속 옵션"
              align="right"
              items={runMenuItems}
              className="win98-btn-compact !min-h-[24px] !px-1 !rounded-l-none border-l-0"
            />
          </div>

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5"
            onClick={toggleLightDark}
            aria-label="Blades 라이트 및 다크 전환"
            title={`라이트/다크 전환 (현재: ${themeMeta.shortName})`}
          >
            <SilkIcon name="contrast" size={13} />
          </button>

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5"
            onClick={() => openSettings("theme")}
            aria-label="테마 및 엔진 설정 열기"
            title="테마 / 엔진 설정 (Ctrl+,)"
          >
            <SilkIcon name="cog" size={13} />
          </button>
        </div>
      </div>
    </header>
  );
}
