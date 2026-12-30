import { type ReactNode, useRef, useState } from "react";
import {
  ALL_DOCK_PANES,
  type DockDropZone,
  type DockNode,
  type DockPaneId,
  type DockPaneMeta,
  listVisiblePanes,
  PANE_META,
} from "../../lib/dockLayout";
import { useEditorStore } from "../../store/editorStore";
import { useLayoutStore } from "../../store/layoutStore";
import { useUiOverlayStore } from "../../store/uiOverlayStore";
import { SilkIcon } from "../SilkIcon";
import { MenuButton } from "../ui/MenuButton";

export const RENPY_DOCK_PANE_MIME = "application/x-renpy-dock-pane";
export const RENPY_ASSET_DOCK_PANE_MIME = "application/x-renpy-asset-dock-pane";

export interface DockController<P extends string> {
  tree: DockNode<P>;
  maximizedPane: P | null;
  activePane: P;
  draggingPane: P | null;
  allPanes: readonly P[];
  meta: Record<P, DockPaneMeta<P>>;
  mimeType: string;
  activePresetId: string | null;
  uiScale: number;
  lastMovedPane: { pane: P; token: number } | null;
  movePane: (source: P, target: P, zone: DockDropZone) => void;
  detachTab: (pane: P, direction?: "right" | "bottom") => void;
  closePane: (pane: P) => void;
  resizeSplit: (splitId: string, dividerIdx: number, nextFirstPct: number) => void;
  equalizeSplit: (splitId: string) => void;
  setActiveTab: (groupId: string, pane: P) => void;
  toggleMaximize: (pane: P) => void;
  setActivePane: (pane: P) => void;
  setDraggingPane: (pane: P | null) => void;
}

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

interface GenericPaneFrameProps<P extends string> {
  paneId: P;
  controller: DockController<P>;
  headerExtra?: ReactNode;
  headerActions?: ReactNode;
  hideHeader?: boolean;
  children: ReactNode;
}

export function GenericPaneFrame<P extends string>({
  paneId,
  controller,
  headerExtra,
  headerActions,
  hideHeader = false,
  children,
}: GenericPaneFrameProps<P>) {
  const meta = controller.meta[paneId];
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

  const isActive = controller.activePane === paneId;
  const isMaximized = controller.maximizedPane === paneId;
  const visiblePanes = listVisiblePanes(controller.tree);
  const canClose = visiblePanes.length > 1;
  const showDropTarget = controller.draggingPane !== null && controller.draggingPane !== paneId;

  const activateAndFocusIfNeeded = (e: React.PointerEvent<HTMLElement>) => {
    controller.setActivePane(paneId);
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
    e.dataTransfer.setData(controller.mimeType, paneId);
    e.dataTransfer.effectAllowed = "move";
    controller.setDraggingPane(paneId);
    controller.setActivePane(paneId);
  };

  const onHeaderDragEnd = () => {
    clearLongPress();
    controller.setDraggingPane(null);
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
      controller.setActivePane(paneId);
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
    if (!controller.draggingPane || controller.draggingPane === paneId) return;
    if (!e.dataTransfer.types.includes(controller.mimeType)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDropZone(computeDropZone(e));
  };

  const onBodyDrop = (e: React.DragEvent<HTMLElement>) => {
    if (!e.dataTransfer.types.includes(controller.mimeType)) return;
    e.preventDefault();
    e.stopPropagation();
    const raw = e.dataTransfer.getData(controller.mimeType) as P;
    const src = (raw && controller.allPanes.includes(raw) ? raw : controller.draggingPane) ?? null;
    const zone = dropZone ?? computeDropZone(e);
    controller.setDraggingPane(null);
    setDropZone(null);
    if (!src || src === paneId) return;
    controller.movePane(src, paneId, zone);
    controller.setActivePane(src);
    announce(`${controller.meta[src].title} → ${meta.title} (${ZONE_LABELS[zone]})`);
  };

  const otherVisiblePanes = controller.allPanes.filter((p) => p !== paneId && visiblePanes.includes(p));
  const moveMenuItems = [
    {
      id: "max-pane",
      label: isMaximized ? "창 원래 크기로 복원" : "창 최대화",
      shortcut: "Ctrl+Shift+M",
      icon: (isMaximized ? "application_side_contract" : "application_side_expand") as "application_side_contract" | "application_side_expand",
      onSelect: () => controller.toggleMaximize(paneId),
    },
    ...(otherVisiblePanes.length > 0
      ? [
          { type: "separator" as const },
          ...otherVisiblePanes.slice(0, 2).map((tgt) => ({
            id: `swap-${tgt}`,
            label: `${controller.meta[tgt].shortTitle}와 위치 맞바꾸기`,
            icon: "arrow_refresh" as const,
            onSelect: () => {
              controller.movePane(paneId, tgt, "swap");
              announce(`${meta.title} ↔ ${controller.meta[tgt].title} 맞바꿈`);
            },
          })),
          {
            id: "move-left",
            label: `${controller.meta[otherVisiblePanes[0]].shortTitle} 왼쪽으로 이동`,
            icon: "arrow_left" as const,
            onSelect: () => controller.movePane(paneId, otherVisiblePanes[0], "left"),
          },
          {
            id: "move-right",
            label: `${controller.meta[otherVisiblePanes[0]].shortTitle} 오른쪽으로 이동`,
            icon: "arrow_right" as const,
            onSelect: () => controller.movePane(paneId, otherVisiblePanes[0], "right"),
          },
          {
            id: "move-tab",
            label: `${controller.meta[otherVisiblePanes[0]].shortTitle}와 탭으로 합치기`,
            icon: "application_split" as const,
            onSelect: () => controller.movePane(paneId, otherVisiblePanes[0], "tab"),
          },
        ]
      : []),
    { type: "separator" as const },
    {
      id: "layout-settings",
      label: "작업 공간 배치 설정...",
      icon: "layout" as const,
      onSelect: () => openSettings("layout"),
    },
    {
      id: "close-pane",
      label: "이 창 닫기",
      icon: "cross" as const,
      disabled: !canClose,
      onSelect: () => controller.closePane(paneId),
    },
  ];

  return (
    <section
      id={`pane-${paneId}`}
      data-pane-region={paneId}
      data-dock-pane={paneId}
      aria-label={meta.title}
      onPointerDownCapture={activateAndFocusIfNeeded}
      onFocusCapture={() => controller.setActivePane(paneId)}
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
            if (!(e.target as HTMLElement).closest("button")) controller.toggleMaximize(paneId);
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
            controller.setActivePane(paneId);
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
              onClick={() => controller.toggleMaximize(paneId)}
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
                onClick={() => controller.closePane(paneId)}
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

export function useScenarioDockController(): DockController<DockPaneId> {
  const tree = useLayoutStore((s) => s.dockTree);
  const maximizedPane = useLayoutStore((s) => s.maximizedPane);
  const activePresetId = useLayoutStore((s) => s.activePresetId);
  const uiScale = useLayoutStore((s) => s.uiScale);
  const lastMovedPane = useLayoutStore((s) => s.lastMovedPane);
  const movePane = useLayoutStore((s) => s.moveDockPane);
  const detachTab = useLayoutStore((s) => s.detachDockTab);
  const closePane = useLayoutStore((s) => s.closePane);
  const resizeSplit = useLayoutStore((s) => s.resizeDockSplit);
  const equalizeSplit = useLayoutStore((s) => s.equalizeDockSplit);
  const setActiveTab = useLayoutStore((s) => s.setActiveDockTab);
  const toggleMaximize = useLayoutStore((s) => s.toggleMaximizePane);
  const activePane = useUiOverlayStore((s) => s.activePane);
  const setActivePane = useUiOverlayStore((s) => s.setActivePane);
  const draggingPane = useUiOverlayStore((s) => s.draggingDockPane);
  const setDraggingPane = useUiOverlayStore((s) => s.setDraggingDockPane);

  return {
    tree,
    maximizedPane,
    activePane,
    draggingPane,
    allPanes: ALL_DOCK_PANES,
    meta: PANE_META,
    mimeType: RENPY_DOCK_PANE_MIME,
    activePresetId,
    uiScale,
    lastMovedPane,
    movePane,
    detachTab,
    closePane,
    resizeSplit,
    equalizeSplit,
    setActiveTab,
    toggleMaximize,
    setActivePane,
    setDraggingPane,
  };
}

interface PaneFrameProps {
  paneId: DockPaneId;
  headerExtra?: ReactNode;
  headerActions?: ReactNode;
  hideHeader?: boolean;
  children: ReactNode;
}

export function PaneFrame(props: PaneFrameProps) {
  const controller = useScenarioDockController();
  return <GenericPaneFrame<DockPaneId> {...props} controller={controller} />;
}
