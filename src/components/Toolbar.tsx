import {useBench} from "../store/workbench";
import { useRef } from "react";
import { computeRovingIndex, isImeComposing } from "../lib/a11y";
import * as api from "../lib/api";
import { ALL_DOCK_PANES, hasPane, PANE_META } from "../lib/dockLayout";
import { BUILTIN_PRESETS, getBuiltinPreset } from "../lib/dockPresets";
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
    guiPast, guiFuture,
    undoStack,
    redoStack,
    activeWorkspace,
    running,
    settings,
    runtimeCaps,
    uiTheme,
    setWorkspace,
    openSettings,
    setNewProjectOpen,
    setProjectHubOpen,
    openExportModal,
    toggleLightDark,
    openProjectPath,
    openSample,
    saveWorkspace,
    triggerSidebarAction,
    undo,
    redo,
    toggleRustAccel,
    runGame,
    lintGame,
    stopGame,
  } = useEditorStore();
  const work=useBench()
  const media=activeWorkspace==="gui"&&work.current?.data.kind!=="gui"
  const saveDirty=activeWorkspace==="gui"?work.dirty:dirty;

  const {
    dockTree,
    activePresetId,
    customPresets,
    maximizedPane,
    applyPreset,
    togglePane,
    toggleMaximizePane,
    resetLayout,
  } = useLayoutStore();
  const activePane = useUiOverlayStore((s) => s.activePane);
  const openPalette = useUiOverlayStore((s) => s.openPalette);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const themeMeta = getThemeMeta(uiTheme);

  const sidebarOpen = hasPane(dockTree, "sidebar");
  const previewOpen = hasPane(dockTree, "preview");
  const inspectorOpen = hasPane(dockTree, "inspector");

  const activePresetLabel =
    (activePresetId && getBuiltinPreset(activePresetId)?.shortName) ||
    (activePresetId && customPresets.find((p) => p.id === activePresetId)?.name) ||
    "사용자 배치";

  const handleOpenFolder = async () => {
    if (!runtimeCaps.can_pick_directory && api.isTauri()) {
      setProjectHubOpen(true);
      return;
    }
    const selected = await api.pickProjectFolder();
    if (selected) {
      await openProjectPath(selected);
    } else if (!api.isTauri()) {
      await openSample();
    }
  };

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
    const tabs: WorkspaceTab[] = ["editor", "graph", "gui", "learn"];
    const next = computeRovingIndex(idx, tabs.length, e.key, { orientation: "horizontal", wrap: true });
    if (next !== null) {
      e.preventDefault();
      e.stopPropagation();
      setWorkspace(tabs[next]);
      toolbarRef.current?.querySelector<HTMLButtonElement>(`[data-ws-tab="${tabs[next]}"]`)?.focus();
    }
  };

  const fileMenuItems = [
    {
      id: "project-hub",
      label: "프로젝트 보관함 (ZIP 관리)...",
      shortcut: "Ctrl+Shift+O",
      icon: "folder_explore" as const,
      onSelect: () => setProjectHubOpen(true),
    },
    {
      id: "new-project",
      label: "새 프로젝트 만들기...",
      shortcut: "Ctrl+Shift+N",
      icon: "folder_palette" as const,
      onSelect: () => setNewProjectOpen(true),
    },
    {
      id: "project-settings",
      label: "프로젝트 설정 (options.rpy)...",
      icon: "cog" as const,
      disabled: !projectIndex,
      onSelect: () => openExportModal("metadata"),
    },
    {
      id: "export-game",
      label: runtimeCaps.is_mobile ? "소스 ZIP 백업 / 내보내기..." : "게임으로 내보내기...",
      shortcut: "Ctrl+Shift+E",
      icon: "folder_go" as const,
      disabled: !projectIndex,
      onSelect: () => openExportModal(runtimeCaps.is_mobile ? "zip" : "sdk"),
    },
    {
      id: "open-gui-studio",
      label: "에셋 열기",
      shortcut: "Ctrl+3",
      icon: "layout" as const,
      onSelect: () => setWorkspace("gui"),
    },
    { type: "separator" as const },
    {
      id: "new-script",
      label: "새 스크립트 파일...",
      icon: "note_add" as const,
      disabled: !projectIndex,
      onSelect: () => triggerSidebarAction("new-script"),
    },
    {
      id: "new-translation",
      label: "새 번역 파일 (tl/)...",
      icon: "translate" as const,
      disabled: !projectIndex,
      onSelect: () => triggerSidebarAction("new-translation"),
    },
    { type: "separator" as const },
    {
      id: "open-project",
      label: runtimeCaps.is_mobile ? "프로젝트 보관함 열기..." : "프로젝트 폴더 열기...",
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
      label: activeWorkspace === "gui" ? "작업본 저장" : `현재 스크립트 저장${dirty ? "*" : ""}`,
      shortcut: "Ctrl+S",
      icon: "disk" as const,
      disabled: !activeFile && activeWorkspace !== "gui",
      onSelect: () => void saveWorkspace(),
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
      label: "명령 검색...",
      shortcut: "Ctrl+K",
      icon: "keyboard" as const,
      onSelect: () => openPalette("commands"),
    },
  ];

  const layoutMenuItems = [
    ...BUILTIN_PRESETS.map((p) => ({
      id: `preset-${p.id}`,
      label: p.name,
      checked: activePresetId === p.id,
      onSelect: () => {
        setWorkspace("editor");
        applyPreset(p.id);
      },
    })),
    ...(customPresets.length > 0
      ? [
          { type: "separator" as const },
          ...customPresets.map((cp) => ({
            id: `cp-${cp.id}`,
            label: `내 프리셋: ${cp.name} (${Math.round(cp.uiScale * 100)}%)`,
            checked: activePresetId === cp.id,
            onSelect: () => {
              setWorkspace("editor");
              applyPreset(cp.id);
            },
          })),
        ]
      : []),
    { type: "separator" as const },
    ...ALL_DOCK_PANES.map((paneId) => ({
      id: `pane-toggle-${paneId}`,
      label: `창 표시: ${PANE_META[paneId].title}`,
      checked: hasPane(dockTree, paneId),
      onSelect: () => togglePane(paneId),
    })),
    { type: "separator" as const },
    {
      id: "maximize-active",
      label: maximizedPane ? "최대화 창 복원" : `현재 창 최대화 (${PANE_META[activePane].shortTitle})`,
      shortcut: "Ctrl+Shift+M",
      icon: "application_side_expand" as const,
      onSelect: () => toggleMaximizePane(activePane),
    },
    {
      id: "save-preset-dlg",
      label: "현재 배치 저장 / UI 배율 설정...",
      icon: "layout" as const,
      onSelect: () => openSettings("layout"),
    },
    {
      id: "reset-layout",
      label: "기본 레이아웃 복원",
      icon: "arrow_refresh" as const,
      onSelect: () => { if (window.confirm("기본 화면 배치로 초기화할까요?")) resetLayout(); },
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
    {
      id: "run-export-game",
      label: "게임으로 내보내기 / 배포판 빌드...",
      shortcut: "Ctrl+Shift+E",
      icon: "folder_go" as const,
      disabled: !projectIndex,
      onSelect: () => openExportModal("sdk"),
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

  const workspaceItems: { id: WorkspaceTab; label: string; icon: "application_split" | "chart_organisation" | "layout" | "help"; shortcut: string }[] = [
    { id: "editor", label: "시나리오", icon: "application_split", shortcut: "Ctrl+1" },
    { id: "graph", label: "분기", icon: "chart_organisation", shortcut: "Ctrl+2" },
    { id: "gui", label: "에셋", icon: "layout", shortcut: "Ctrl+3" },
    { id: "learn", label: "학습", icon: "help", shortcut: "Ctrl+4" },
  ];

  return (
    <header
      className="shrink-0 win98-panel select-none border-b border-[var(--ui-border)]"
      data-pane-region="toolbar"
      aria-label="주 도구 모음"
      onContextMenu={(e) => {
        e.preventDefault();
        openContextMenu({
          x: e.clientX,
          y: e.clientY,
          label: "도구 모음 메뉴",
          items: [
            { id: "tb-cmd", label: "명령 검색 열기", shortcut: "Ctrl+K", icon: "find", onSelect: () => openPalette("commands") },
            { type: "separator" },
            { id: "tb-sidebar", label: "탐색기 창 표시", shortcut: "Ctrl+B", checked: sidebarOpen, onSelect: () => togglePane("sidebar") },
            { id: "tb-preview", label: "장면 미리보기 표시", shortcut: "Ctrl+Alt+P", checked: previewOpen, onSelect: () => togglePane("preview") },
            { id: "tb-inspector", label: "속성 표시", shortcut: "Ctrl+Alt+B", checked: inspectorOpen, onSelect: () => togglePane("inspector") },
            { type: "separator" },
            { id: "tb-layout", label: "작업 공간 배치 설정...", icon: "layout", onSelect: () => openSettings("layout") },
            { id: "tb-theme", label: "라이트 / 다크 전환", icon: "contrast", onSelect: toggleLightDark },
          ],
        });
      }}
    >
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="Ren'Py Studio 도구 모음"
        aria-orientation="horizontal"
        onKeyDown={onToolbarKeyDown}
        className="studio-toolbar px-2 grid items-center gap-2"
      >
        {/* Left: App Badge + File Menu + Save + Undo/Redo + Breadcrumb */}
        <div className="flex items-center gap-1 min-w-0">
          <span className="hidden sm:inline-flex items-center gap-1 pr-1.5 mr-0.5 font-bold text-[11.5px] text-[var(--ui-accent)] shrink-0">
            <SilkIcon name="script_code" size={14} />
            <span className="hidden xl:inline">Ren&apos;Py Studio</span>
          </span>
          <span className="hidden sm:inline-block ui-divider-v" aria-hidden="true" />

          <MenuButton
            label="파일"
            ariaLabel="파일 메뉴"
            title="파일 메뉴"
            icon="folder"
            items={fileMenuItems}
            className="win98-btn-compact !min-h-[24px] !px-2 shrink-0"
          />

          <button
            type="button"
            className={`win98-btn-compact !min-h-[24px] !px-2 shrink-0 ${saveDirty ? "win98-btn-primary" : ""}`}
            onClick={() => void saveWorkspace()}
            disabled={!activeFile && activeWorkspace !== "gui"}
            aria-label={activeWorkspace === "gui" ? "작업본 저장" : dirty ? "저장 (변경사항 있음)" : "저장"}
            title={activeWorkspace === "gui" ? "작업본 저장 (Ctrl+S)" : "저장 (Ctrl+S)"}
            data-pane-focus
          >
            <SilkIcon name="disk" size={13} />
            <span className="hidden md:inline">{activeWorkspace === "gui" ? (saveDirty?"저장*":"저장") : dirty ? "저장*" : "저장"}</span>
          </button>

          <span className="ui-divider-v" aria-hidden="true" />

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5 shrink-0"
            onClick={undo}
            disabled={(activeWorkspace==="gui"&&!media&&!work.editing)||!media && (activeWorkspace === "gui" ? guiPast : undoStack).length === 0}
            aria-label="실행 취소"
            title="실행 취소 (Ctrl+Z)"
          >
            <SilkIcon name="arrow_undo" size={13} />
          </button>
          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5 shrink-0"
            onClick={redo}
            disabled={(activeWorkspace==="gui"&&!media&&!work.editing)||!media && (activeWorkspace === "gui" ? guiFuture : redoStack).length === 0}
            aria-label="다시 실행"
            title="다시 실행 (Ctrl+Y)"
          >
            <SilkIcon name="arrow_redo" size={13} />
          </button>

          <button
            type="button"
            onClick={() => openPalette("files")}
            style={{display:activeWorkspace==="gui"?"none":undefined}}
            className="win98-plain-btn hidden lg:inline-flex items-center gap-1 ml-1 px-2 h-[22px] win98-inset text-[10.5px] font-mono text-[var(--ui-text)] max-w-[180px] truncate ui-row-hover"
            title="빠른 파일·라벨 이동 (Ctrl+P)"
          >
            <SilkIcon name="page_white_code" size={12} />
            <span className="truncate">
              {activeFile ? `${activeFile}${dirty ? "*" : ""}` : projectIndex?.name ?? "프로젝트 없음"}
            </span>
          </button>
        </div>

        {/* Center: Workspace Tabs */}
        <div role="tablist" aria-label="작업 공간" className="ui-segmented shrink-0">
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
                className={`win98-btn-compact !min-h-[22px] !px-2.5 ${active ? "is-active text-[var(--ui-accent)] font-semibold" : ""}`}
              >
                <SilkIcon name={ws.icon} size={13} />
                <span>{ws.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Palette + Layout Presets + Quick Pane Toggles + Run Split + Theme/Settings */}
        <div className="flex items-center gap-1 shrink-0">
          {activeWorkspace === "editor" && (
            <>
              <MenuButton
                label={activePresetLabel}
                ariaLabel="레이아웃 프리셋 및 창 표시 메뉴"
                title={`레이아웃 프리셋 · ${activePresetLabel} · 창 복원`}
                icon="layout"
                align="right"
                items={layoutMenuItems}
                className="win98-btn-compact !min-h-[24px] !px-2 shrink-0"
              />

              <div className="hidden sm:flex items-center gap-0.5" role="group" aria-label="창 표시 설정">
                <button
                  type="button"
                  aria-label="탐색기 열기/닫기"
                  aria-pressed={sidebarOpen}
                  title="탐색기 표시/숨기기 (Ctrl+B)"
                  onClick={() => togglePane("sidebar")}
                  className={`win98-btn-compact !min-h-[24px] !px-1.5 ${sidebarOpen ? "is-active" : ""}`}
                >
                  <SilkIcon name="application_side_expand" size={13} />
                </button>
                <button
                  type="button"
                  aria-label="장면 미리보기 열기/닫기"
                  aria-pressed={previewOpen}
                  title="장면 미리보기 표시/숨기기 (Ctrl+Alt+P)"
                  onClick={() => togglePane("preview")}
                  className={`win98-btn-compact !min-h-[24px] !px-1.5 ${previewOpen ? "is-active" : ""}`}
                >
                  <SilkIcon name="eye" size={13} />
                </button>
                <button
                  type="button"
                  aria-label="속성 열기/닫기"
                  aria-pressed={inspectorOpen}
                  title="속성 표시/숨기기 (Ctrl+Alt+B)"
                  onClick={() => togglePane("inspector")}
                  className={`win98-btn-compact !min-h-[24px] !px-1.5 ${inspectorOpen ? "is-active" : ""}`}
                >
                  <SilkIcon name="application_side_contract" size={13} />
                </button>
              </div>
              <span className="ui-divider-v" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-2"
            onClick={() => openPalette("commands")}
            aria-label="명령 검색 열기"
            title="명령 검색 (Ctrl+K / Ctrl+Shift+P)"
          >
            <SilkIcon name="find" size={13} />
            <span className="hidden xl:inline text-[10.5px]">명령</span>
            <kbd className="ui-kbd hidden lg:inline px-1 py-0 text-[9px] font-mono leading-tight">Ctrl+K</kbd>
          </button>

          <span className="ui-divider-v" aria-hidden="true" />

          {runtimeCaps.is_mobile ? (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                className="win98-btn-compact !min-h-[24px] !px-2"
                onClick={() => setProjectHubOpen(true)}
                title="프로젝트 보관함 (Ctrl+Shift+O)"
              >
                <SilkIcon name="folder_explore" size={13} />
                <span>보관함</span>
              </button>
              <button
                type="button"
                className="win98-btn-compact win98-btn-primary !min-h-[24px] !px-2"
                disabled={!projectIndex}
                onClick={() => openExportModal("zip")}
                title="소스 ZIP 백업 (Ctrl+Shift+E)"
              >
                <SilkIcon name="disk" size={13} />
                <span>ZIP 백업</span>
              </button>
            </div>
          ) : (
            <div className="run-actions inline-flex items-center">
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
                      : "Ren'Py 실행 — 기본 엔진 (F5)"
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
          )}

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5"
            onClick={toggleLightDark}
            aria-label="라이트 및 다크 테마 전환"
            title={`라이트/다크 전환 (현재: ${themeMeta.shortName})`}
          >
            <SilkIcon name="contrast" size={13} />
          </button>

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-1.5"
            onClick={() => openSettings("theme")}
            aria-label="테마 및 레이아웃 설정 열기"
            title="앱 테마 / 작업 공간 배치 / 엔진 설정 (Ctrl+,)"
          >
            <SilkIcon name="cog" size={13} />
          </button>
        </div>
      </div>
    </header>
  );
}
