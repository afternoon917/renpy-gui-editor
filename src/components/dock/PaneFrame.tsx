import { type ReactNode, useRef, useState } from "react";
import {
  ALL_DOCK_PANES,
  type DockDropZone,
  type DockPaneId,
  listVisiblePanes,
  PANE_META,
} from "../../lib/dockLayout";
import { useEditorStore } from "../../store/editorStore";
import { useLayoutStore } from "../../store/layoutStore";
import { useUiOverlayStore } from "../../store/uiOverlayStore";
import { SilkIcon } from "../SilkIcon";
import { MenuButton } from "../ui/MenuButton";

export const RENPY_DOCK_PANE_MIME = "application/x-renpy-dock-pane";

const ZONE_LABELS: Record<DockDropZone, string> = {
  left: "왼쪽으로 분할 이동",
  right: "오른쪽으로 분할 이동",
  top: "위로 분할 이동",
  bottom: "아래로 분할 이동",
  tab: "탭으로 합치기 (Shift: 맞바꾸기)",
  swap: "위치 맞바꾸기",
};

function computeDropZone(e: React.DragEvent<HTMLElement>): DockDropZone {
  const rect = e.currentTarget.getBoundingClientRect();
  const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
  const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
  if (rx < 0.26) return "left";
  if (rx > 0.74) return "right";
  if (ry < 0.26) return "top";
  if (ry > 0.74) return "bottom";
  return e.shiftKey ? "swap" : "tab";
}

function isFocusableInteractive(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return Boolean(
    el.closest(
      'button, a, input, textarea, select, [contenteditable="true"], .cm-editor, [role="option"], [role="treeitem"], [role="slider"], [role="tab"], [role="menu"]',
    ),
  );
}

interface PaneFrameProps {
  paneId: DockPaneId;
  headerExtra?: ReactNode;
  headerActions?: ReactNode;
  hideHeader?: boolean;
  children: ReactNode;
}

export function PaneFrame({
  paneId,
  headerExtra,
  headerActions,
  hideHeader = false,
  children,
}: PaneFrameProps) {
  const meta = PANE_META[paneId];
  const dockTree = useLayoutStore((s) => s.dockTree);
  const maximizedPane = useLayoutStore((s) => s.maximizedPane);
  const moveDockPane = useLayoutStore((s) => s.moveDockPane);
  const closePane = useLayoutStore((s) => s.closePane);
  const toggleMaximizePane = useLayoutStore((s) => s.toggleMaximizePane);

  const activePane = useUiOverlayStore((s) => s.activePane);
  const setActivePane = useUiOverlayStore((s) => s.setActivePane);
  const draggingDockPane = useUiOverlayStore((s) => s.draggingDockPane);
  const setDraggingDockPane = useUiOverlayStore((s) => s.setDraggingDockPane);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const announce = useUiOverlayStore((s) => s.announce);
  const openSettings = useEditorStore((s) => s.openSettings);

  const [dropZone, setDropZone] = useState<DockDropZone | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const isActive = activePane === paneId;
  const isMaximized = maximizedPane === paneId;
  const visiblePanes = listVisiblePanes(dockTree);
  const canClose = visiblePanes.length > 1;
  const showDropTarget = draggingDockPane !== null && draggingDockPane !== paneId;

  const activateAndFocusIfNeeded = (e: React.PointerEvent<HTMLElement>) => {
    setActivePane(paneId);
    if (!isFocusableInteractive(e.target)) {
      const container = e.currentTarget;
      window.setTimeout(() => {
        const preferred = container.querySelector<HTMLElement>("[data-pane-focus]");
        if (preferred && preferred.getClientRects().length > 0) {
          preferred.focus();
          return;
        }
        const cmContent = container.querySelector<HTMLElement>(".cm-content");
        if (cmContent) cmContent.focus();
      }, 0);
    }
  };

  const onHeaderDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    clearLongPress();
    e.dataTransfer.setData(RENPY_DOCK_PANE_MIME, paneId);
    e.dataTransfer.effectAllowed = "move";
    setDraggingDockPane(paneId);
    setActivePane(paneId);
  };

  const onHeaderDragEnd = () => {
    clearLongPress();
    setDraggingDockPane(null);
    setDropZone(null);
  };

  const onHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    if ((e.target as HTMLElement).closest("button")) return;
    clearLongPress();
    const x = e.clientX;
    const y = e.clientY;
    longPressOriginRef.current = { x, y };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressOriginRef.current = null;
      setActivePane(paneId);
      openContextMenu({
        x,
        y,
        label: `${meta.title} 배치 메뉴`,
        items: moveMenuItems,
      });
    }, 500);
  };

  const onHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 8) {
      clearLongPress();
    }
  };

  const onBodyDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (!draggingDockPane || draggingDockPane === paneId) return;
    if (!e.dataTransfer.types.includes(RENPY_DOCK_PANE_MIME)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDropZone(computeDropZone(e));
  };

  const onBodyDrop = (e: React.DragEvent<HTMLElement>) => {
    if (!e.dataTransfer.types.includes(RENPY_DOCK_PANE_MIME)) return;
    e.preventDefault();
    e.stopPropagation();
    const src = (e.dataTransfer.getData(RENPY_DOCK_PANE_MIME) as DockPaneId) || draggingDockPane;
    const zone = dropZone ?? computeDropZone(e);
    setDraggingDockPane(null);
    setDropZone(null);
    if (!src || src === paneId) return;
    moveDockPane(src, paneId, zone);
    setActivePane(src);
    announce(`${PANE_META[src].title} → ${meta.title} (${ZONE_LABELS[zone]})`);
  };

  const otherVisiblePanes = ALL_DOCK_PANES.filter((p) => p !== paneId && visiblePanes.includes(p));
  const moveMenuItems = [
    {
      id: "max-pane",
      label: isMaximized ? "창 원래 크기로 복원" : "창 최대화",
      shortcut: "Ctrl+Shift+M",
      icon: (isMaximized ? "application_side_contract" : "application_side_expand") as "application_side_contract" | "application_side_expand",
      onSelect: () => toggleMaximizePane(paneId),
    },
    ...(otherVisiblePanes.length > 0
      ? [
          { type: "separator" as const },
          ...otherVisiblePanes.slice(0, 2).map((tgt) => ({
            id: `swap-${tgt}`,
            label: `${PANE_META[tgt].shortTitle}와 위치 맞바꾸기`,
            icon: "arrow_refresh" as const,
            onSelect: () => {
              moveDockPane(paneId, tgt, "swap");
              announce(`${meta.title} ↔ ${PANE_META[tgt].title} 맞바꿈`);
            },
          })),
          {
            id: "move-left",
            label: `${PANE_META[otherVisiblePanes[0]].shortTitle} 왼쪽으로 이동`,
            icon: "arrow_left" as const,
            onSelect: () => moveDockPane(paneId, otherVisiblePanes[0], "left"),
          },
          {
            id: "move-right",
            label: `${PANE_META[otherVisiblePanes[0]].shortTitle} 오른쪽으로 이동`,
            icon: "arrow_right" as const,
            onSelect: () => moveDockPane(paneId, otherVisiblePanes[0], "right"),
          },
          {
            id: "move-tab",
            label: `${PANE_META[otherVisiblePanes[0]].shortTitle}와 탭으로 합치기`,
            icon: "application_split" as const,
            onSelect: () => moveDockPane(paneId, otherVisiblePanes[0], "tab"),
          },
        ]
      : []),
    { type: "separator" as const },
    {
      id: "layout-settings",
      label: "화면 · 레이아웃 설정...",
      icon: "layout" as const,
      onSelect: () => openSettings("layout"),
    },
    {
      id: "close-pane",
      label: "이 창 닫기",
      icon: "cross" as const,
      disabled: !canClose,
      onSelect: () => closePane(paneId),
    },
  ];

  return (
    <section
      id={`pane-${paneId}`}
      data-pane-region={paneId}
      aria-label={meta.title}
      onPointerDownCapture={activateAndFocusIfNeeded}
      onFocusCapture={() => setActivePane(paneId)}
      onDragOver={onBodyDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropZone(null);
      }}
      onDrop={onBodyDrop}
      className={`ui-pane-frame relative w-full h-full min-w-0 min-h-0 flex flex-col overflow-hidden ${
        isActive ? "is-active-pane" : ""
      }`}
    >
      {!hideHeader && (
        <div
          draggable={!isMaximized}
          onDoubleClick={(e) => {
            if (!(e.target as HTMLElement).closest("button")) toggleMaximizePane(paneId);
          }}
          onDragStart={onHeaderDragStart}
          onDragEnd={onHeaderDragEnd}
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={clearLongPress}
          onPointerCancel={clearLongPress}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setActivePane(paneId);
            openContextMenu({
              x: e.clientX,
              y: e.clientY,
              label: `${meta.title} 배치 메뉴`,
              items: moveMenuItems,
            });
          }}
          title={`${meta.title} — 드래그하여 분할·탭 결합·맞바꾸기 · 우클릭/길게 누르기: 배치 메뉴`}
          className={`ui-pane-header shrink-0 h-[28px] px-1.5 flex items-center justify-between gap-1.5 select-none ${
            !isMaximized ? "cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <SilkIcon name={meta.icon} size={12} />
            <span className="ui-pane-title font-bold text-[12px] truncate">{meta.title}</span>
            {headerExtra}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={() => toggleMaximizePane(paneId)}
              aria-label={isMaximized ? `${meta.title} 복원` : `${meta.title} 최대화`}
              title={isMaximized ? "복원 (Ctrl+Shift+M / Esc)" : "최대화 (Ctrl+Shift+M)"}
              className="win98-plain-btn ui-pane-hdr-btn"
            >
              {isMaximized ? "❐" : "□"}
            </button>
            <MenuButton
              ariaLabel={`${meta.title} 배치 메뉴`}
              title="창 이동 · 맞바꾸기 · 탭 합치기"
              align="right"
              showCaret={false}
              label="⋮"
              items={moveMenuItems}
              className="win98-plain-btn ui-pane-hdr-btn font-bold"
            />
            {canClose && (
              <button
                type="button"
                onClick={() => closePane(paneId)}
                aria-label={`${meta.title} 닫기`}
                title="이 창 닫기 (레이아웃 메뉴에서 다시 열기)"
                className="win98-plain-btn ui-pane-hdr-btn"
              >
                ×
              </button>
            )}
          </div>
        </div>
      )}

      <div className="pane-body flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col">
        {children}
      </div>

      {/* 5-Zone Docking Drop Preview Overlay */}
      {showDropTarget && dropZone && (
        <div className={`ui-dock-drop-overlay is-${dropZone} pointer-events-none`}>
          <span className="ui-dock-drop-badge">{ZONE_LABELS[dropZone]}</span>
        </div>
      )}
    </section>
  );
}
