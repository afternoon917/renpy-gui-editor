import { useRef } from "react";
import { computeRovingIndex, isImeComposing } from "../lib/a11y";
import * as api from "../lib/api";
import { confirmAction } from "../lib/confirmDialog";
import {
  ALL_ASSET_DOCK_PANES,
  ALL_DOCK_PANES,
  ASSET_PANE_META,
  hasPane,
  listVisiblePanes,
  PANE_META,
} from "../lib/dockLayout";
import { ASSET_BUILTIN_PRESETS, BUILTIN_PRESETS } from "../lib/dockPresets";
import { toggleEditorPane, toggleMaximizeActivePane } from "../lib/paneCommands";
import { useEditorStore, type WorkspaceTab } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { useBench } from "../store/workbench";
import { SilkIcon } from "./SilkIcon";
import { DesktopMenuBar, type DesktopMenuDef } from "./ui/DesktopMenuBar";
import { MenuButton } from "./ui/MenuButton";

export function Toolbar() {
  const {
    projectIndex,
    activeFile,
    dirty,
    guiPast,
    guiFuture,
    undoStack,
    redoStack,
    activeWorkspace,
    running,
    settings,
    runtimeCaps,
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
  const work = useBench();
  const media = activeWorkspace === "gui" && work.current?.data.kind !== "gui";
  const saveDirty = activeWorkspace === "gui" ? work.dirty : dirty;

  const {
    dockTree,
    activePresetId,
    customPresets,
    maximizedPane,
    applyPreset,
    resetLayout,
    assetDockTree,
    assetActivePresetId,
    assetMaximizedPane,
    applyAssetPreset,
    toggleAssetPane,
    resetAssetLayout,
  } = useLayoutStore();
  const activePane = useUiOverlayStore((s) => s.activePane);
  const activeAssetPane = useUiOverlayStore((s) => s.activeAssetPane);
  const announce = useUiOverlayStore((s) => s.announce);
  const openPalette = useUiOverlayStore((s) => s.openPalette);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const visibleAssetPanes = listVisiblePanes(assetDockTree);

  const sidebarOpen = hasPane(dockTree, "sidebar");
  const previewOpen = hasPane(dockTree, "preview");
  const inspectorOpen = hasPane(dockTree, "inspector");

  const historyScopeActive = activeWorkspace === "editor" || activeWorkspace === "gui";
  const undoDisabled =
    !historyScopeActive ||
    (activeWorkspace === "gui" && !media && !work.editing) ||
    (media
      ? !work.mediaHistory?.canUndo
      : (activeWorkspace === "gui" ? guiPast : undoStack).length === 0);
  const redoDisabled =
    !historyScopeActive ||
    (activeWorkspace === "gui" && !media && !work.editing) ||
    (media
      ? !work.mediaHistory?.canRedo
      : (activeWorkspace === "gui" ? guiFuture : redoStack).length === 0);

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

  const menus: DesktopMenuDef[] = [
    {
      id: "file",
      label: "파일",
      ariaLabel: "파일 메뉴",
      badgeDot: saveDirty,
      items: [
        {
          id: "project-hub",
          label: "프로젝트 보관함 (ZIP)…",
          shortcut: "Ctrl+Shift+O",
          icon: "folder_explore",
          onSelect: () => setProjectHubOpen(true),
        },
        {
          id: "new-project",
          label: "새 프로젝트…",
          shortcut: "Ctrl+Shift+N",
          icon: "folder_palette",
          onSelect: () => setNewProjectOpen(true),
        },
        ...(!runtimeCaps.is_mobile
          ? [
              {
                id: "open-project",
                label: "프로젝트 폴더 열기…",
                shortcut: "Ctrl+O",
                icon: "folder" as const,
                onSelect: () => void handleOpenFolder(),
              },
            ]
          : []),
        {
          id: "open-sample",
          label: "공식 예제(The Question) 열기",
          icon: "book_open",
          onSelect: () => void openSample(),
        },
        { type: "separator" },
        {
          id: "save-file",
          label:
            activeWorkspace === "gui"
              ? `작업본 저장${work.dirty ? "*" : ""}`
              : `저장${dirty ? "*" : ""}`,
          shortcut: "Ctrl+S",
          icon: "disk",
          disabled: !activeFile && activeWorkspace !== "gui",
          onSelect: () => void saveWorkspace(),
        },
        {
          id: "new-script",
          label: "새 스크립트 파일…",
          icon: "note_add",
          disabled: !projectIndex,
          onSelect: () => triggerSidebarAction("new-script"),
        },
        {
          id: "new-translation",
          label: "새 번역 파일 (tl/)…",
          icon: "translate",
          disabled: !projectIndex,
          onSelect: () => triggerSidebarAction("new-translation"),
        },
        { type: "separator" },
        {
          id: "project-settings",
          label: "프로젝트 설정 (options.rpy)…",
          icon: "cog",
          disabled: !projectIndex,
          onSelect: () => openExportModal("metadata"),
        },
        {
          id: "export-game",
          label: runtimeCaps.is_mobile ? "소스 ZIP 백업…" : "게임으로 내보내기…",
          shortcut: "Ctrl+Shift+E",
          icon: "folder_go",
          disabled: !projectIndex,
          onSelect: () => openExportModal(runtimeCaps.is_mobile ? "zip" : "sdk"),
        },
      ],
    },
    {
      id: "edit",
      label: "편집",
      ariaLabel: "편집 메뉴",
      items: [
        {
          id: "edit-undo",
          label: "실행 취소",
          shortcut: "Ctrl+Z",
          icon: "arrow_undo",
          disabled: undoDisabled,
          onSelect: undo,
        },
        {
          id: "edit-redo",
          label: "다시 실행",
          shortcut: "Ctrl+Y",
          icon: "arrow_redo",
          disabled: redoDisabled,
          onSelect: redo,
        },
        { type: "separator" },
        {
          id: "quick-open",
          label: "빠른 파일·라벨 이동…",
          shortcut: "Ctrl+P",
          icon: "find",
          onSelect: () => openPalette("files"),
        },
        {
          id: "goto-line",
          label: "줄 번호로 이동…",
          shortcut: "Ctrl+G",
          icon: "bullet_go",
          onSelect: () => openPalette("line"),
        },
        {
          id: "cmd-palette",
          label: "명령 검색…",
          shortcut: "Ctrl+K",
          icon: "keyboard",
          onSelect: () => openPalette("commands"),
        },
      ],
    },
    {
      id: "view",
      label: "보기",
      ariaLabel: "보기 및 레이아웃 메뉴",
      items:
        activeWorkspace === "gui"
          ? [
              ...ASSET_BUILTIN_PRESETS.map((p) => ({
                id: `asset-preset-${p.id}`,
                label: p.name,
                checked: assetActivePresetId === p.id,
                onSelect: () => {
                  applyAssetPreset(p.id);
                  announce(`에셋 레이아웃 프리셋 적용됨: ${p.name}`);
                },
              })),
              ...(assetActivePresetId === null
                ? [
                    {
                      id: "asset-preset-custom-current",
                      label: "사용자 지정 배치",
                      checked: true,
                      disabled: true,
                      onSelect: () => openSettings("layout"),
                    },
                  ]
                : []),
              { type: "separator" as const },
              ...ALL_ASSET_DOCK_PANES.map((paneId) => {
                const isOpen = hasPane(assetDockTree, paneId);
                return {
                  id: `asset-pane-toggle-${paneId}`,
                  label: `창 표시: ${ASSET_PANE_META[paneId].title}`,
                  shortcut:
                    paneId === "asset_list"
                      ? "Ctrl+B"
                      : paneId === "asset_inspector"
                        ? "Ctrl+Alt+B"
                        : undefined,
                  checked: isOpen,
                  disabled: isOpen && visibleAssetPanes.length <= 1,
                  onSelect: () => toggleAssetPane(paneId),
                };
              }),
              { type: "separator" as const },
              {
                id: "asset-maximize-active",
                label: assetMaximizedPane
                  ? "최대화 창 복원"
                  : `현재 창 최대화 (${ASSET_PANE_META[activeAssetPane].shortTitle})`,
                shortcut: "Ctrl+Shift+M",
                icon: "application_side_expand" as const,
                onSelect: toggleMaximizeActivePane,
              },
              {
                id: "asset-layout-settings",
                label: "배치 · UI 배율 설정…",
                icon: "layout" as const,
                onSelect: () => openSettings("layout"),
              },
              {
                id: "asset-reset-layout",
                label: "기본 에셋 배치 복원",
                icon: "arrow_refresh" as const,
                onSelect: () => {
                  resetAssetLayout(runtimeCaps.is_mobile);
                  announce("기본 에셋 레이아웃으로 복원되었습니다");
                },
              },
            ]
          : [
              ...BUILTIN_PRESETS.map((p) => ({
                id: `preset-${p.id}`,
                label: p.name,
                checked: activePresetId === p.id,
                onSelect: () => {
                  setWorkspace("editor");
                  applyPreset(p.id);
                },
              })),
              ...(activePresetId === null
                ? [
                    {
                      id: "preset-custom-current",
                      label: "사용자 지정",
                      checked: true,
                      onSelect: () => openSettings("layout"),
                    },
                  ]
                : []),
              ...(customPresets.length > 0
                ? [
                    { type: "separator" as const },
                    ...customPresets.map((cp) => ({
                      id: `cp-${cp.id}`,
                      label: `${cp.name} (${Math.round(cp.uiScale * 100)}%)`,
                      checked: activePresetId === cp.id,
                      onSelect: () => {
                        setWorkspace("editor");
                        applyPreset(cp.id);
                      },
                    })),
                  ]
                : []),
              { type: "separator" as const },
              ...ALL_DOCK_PANES.filter((id) => !(runtimeCaps.is_mobile && id === "console")).map((paneId) => ({
                id: `pane-toggle-${paneId}`,
                label: `창 표시: ${PANE_META[paneId].title}`,
                checked: hasPane(dockTree, paneId),
                onSelect: () => toggleEditorPane(paneId),
              })),
              { type: "separator" as const },
              {
                id: "maximize-active",
                label: maximizedPane ? "최대화 창 복원" : `현재 창 최대화 (${PANE_META[activePane].shortTitle})`,
                shortcut: "Ctrl+Shift+M",
                icon: "application_side_expand" as const,
                onSelect: toggleMaximizeActivePane,
              },
              {
                id: "save-preset-dlg",
                label: "배치·UI 배율 설정…",
                icon: "layout" as const,
                onSelect: () => openSettings("layout"),
              },
              {
                id: "reset-layout",
                label: "기본 레이아웃 복원",
                icon: "arrow_refresh" as const,
                onSelect: () => {
                  void confirmAction({
                    title: "기본 레이아웃 복원",
                    message: "기본 화면 배치로 초기화할까요?",
                    confirmLabel: "초기화",
                    cancelLabel: "취소",
                  }).then((ok) => {
                    if (ok) resetLayout();
                  });
                },
              },
            ],
    },
    {
      id: "settings",
      label: "설정",
      ariaLabel: "설정 메뉴",
      items: [
        {
          id: "open-theme-settings",
          label: "앱 테마…",
          shortcut: "Ctrl+,",
          icon: "color_wheel",
          onSelect: () => openSettings("theme"),
        },
        {
          id: "open-layout-settings",
          label: "작업 공간 배치와 배율…",
          icon: "layout",
          onSelect: () => openSettings("layout"),
        },
        ...(!runtimeCaps.is_mobile
          ? [
              { type: "separator" as const },
              {
                id: "open-engine-settings",
                label: "Ren'Py 엔진 연결…",
                icon: "cog" as const,
                onSelect: () => openSettings("engine"),
              },
            ]
          : []),
      ],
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
      label: "게임으로 내보내기 / 배포판 빌드…",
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
      id: "run-engine-settings",
      label: "엔진 경로 설정…",
      icon: "cog" as const,
      onSelect: () => openSettings("engine"),
    },
  ];

  const workspaceItems: {
    id: WorkspaceTab;
    label: string;
    icon: "application_split" | "chart_organisation" | "layout" | "help";
    shortcut: string;
  }[] = [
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
            ...(activeWorkspace === "gui"
              ? [
                  { id: "tb-asset-list", label: "에셋 목록 표시", shortcut: "Ctrl+B", checked: hasPane(assetDockTree, "asset_list"), onSelect: () => toggleAssetPane("asset_list") },
                  { id: "tb-asset-inspector", label: "에셋 속성 표시", shortcut: "Ctrl+Alt+B", checked: hasPane(assetDockTree, "asset_inspector"), onSelect: () => toggleAssetPane("asset_inspector") },
                  { id: "tb-asset-code", label: "GUI 코드 표시", checked: hasPane(assetDockTree, "asset_code"), onSelect: () => toggleAssetPane("asset_code") },
                ]
              : [
                  { id: "tb-sidebar", label: "탐색기 창 표시", shortcut: "Ctrl+B", checked: sidebarOpen, onSelect: () => toggleEditorPane("sidebar") },
                  { id: "tb-preview", label: "장면 미리보기 표시", shortcut: "Ctrl+Alt+P", checked: previewOpen, onSelect: () => toggleEditorPane("preview") },
                  { id: "tb-inspector", label: "속성 표시", shortcut: "Ctrl+Alt+B", checked: inspectorOpen, onSelect: () => toggleEditorPane("inspector") },
                ]),
            { type: "separator" },
            { id: "tb-layout", label: "작업 공간 배치 설정…", icon: "layout", onSelect: () => openSettings("layout") },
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
        className="studio-toolbar px-2 grid items-center gap-2"
      >
        {/* Left: Compact brand mark + Flat native desktop menubar */}
        <div className="flex items-center gap-1 min-w-0">
          <span
            className="inline-flex items-center justify-center w-6 h-6 text-[var(--ui-accent)] shrink-0"
            title={activeFile ? `Ren'Py Studio · ${activeFile}${saveDirty ? "*" : ""}` : `Ren'Py Studio · ${projectIndex?.name ?? "프로젝트 없음"}`}
          >
            <SilkIcon name="script_code" size={15} />
          </span>
          <DesktopMenuBar menus={menus} />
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

        {/* Right: Search icon + single primary action */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            className="win98-plain-btn ui-toolbar-icon-btn"
            onClick={() => openPalette("commands")}
            aria-label="명령 검색"
            title="명령 검색 (Ctrl+K)"
          >
            <SilkIcon name="find" size={15} />
          </button>

          {runtimeCaps.is_mobile ? (
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary !min-h-[26px] !px-2.5"
              disabled={!projectIndex}
              onClick={() => openExportModal("zip")}
              title="소스 ZIP 백업 (Ctrl+Shift+E)"
            >
              <SilkIcon name="disk" size={13} />
              <span>ZIP 백업</span>
            </button>
          ) : (
            <div className="run-actions inline-flex items-center">
              {running ? (
                <button
                  type="button"
                  className="win98-btn-compact win98-btn-primary !min-h-[26px] !px-2.5 !rounded-r-none"
                  onClick={() => void stopGame()}
                  title="실행 중지 (Shift+F5)"
                >
                  <SilkIcon name="control_stop_blue" size={13} />
                  <span>중지</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="win98-btn-compact win98-btn-primary !min-h-[26px] !px-2.5 !rounded-r-none"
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
                </button>
              )}
              <MenuButton
                ariaLabel="실행 및 Lint 옵션 메뉴"
                title="Lint / Rust 가속 옵션"
                align="right"
                items={runMenuItems}
                className="win98-btn-compact !min-h-[26px] !px-1 !rounded-l-none border-l-0"
              />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
