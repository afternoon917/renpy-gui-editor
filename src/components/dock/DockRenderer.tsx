import { Component, type ReactNode, useEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing } from "../../lib/a11y";
import {
  type DockNode,
  type DockPaneId,
  listVisiblePanes,
  minPctForNodeWith,
} from "../../lib/dockLayout";
import { motionMs, playMotion } from "../../lib/motion";
import { getCssZoomFactor } from "../../lib/uiScale";
import { useEditorStore } from "../../store/editorStore";
import { useLayoutStore } from "../../store/layoutStore";
import { useUiOverlayStore } from "../../store/uiOverlayStore";
import { AssetSidebar } from "../AssetSidebar";
import { CodeEditor } from "../CodeEditor";
import { InspectorPanel } from "../InspectorPanel";
import { ConsolePane } from "../RunConsole";
import { BlockInsertMenuButton, ScenarioBlockList } from "../ScenarioBlockList";
import { ScenePreview } from "../ScenePreview";
import { SceneTimeline } from "../SceneTimeline";
import { SilkIcon } from "../SilkIcon";
import { MenuButton } from "../ui/MenuButton";
import { SplitHandle } from "../ui/SplitHandle";
import { type DockController, GenericPaneFrame, useScenarioDockController } from "./PaneFrame";

function renderPaneBody(paneId: DockPaneId) {
  switch (paneId) {
    case "sidebar":
      return <AssetSidebar />;
    case "preview":
      return <ScenePreview />;
    case "timeline":
      return <SceneTimeline />;
    case "blocks":
      return <ScenarioBlockList />;
    case "code":
      return <CodeEditor />;
    case "inspector":
      return <InspectorPanel />;
    case "console":
      return <ConsolePane />;
  }
}

function PaneHeaderExtras({ paneId }: { paneId: DockPaneId }) {
  const activeFile = useEditorStore((s) => s.activeFile);
  const blocks = useEditorStore((s) => s.blocks);
  const selectedBlockIndex = useEditorStore((s) => s.selectedBlockIndex);
  const cursorLine = useEditorStore((s) => s.cursorLine);
  const cursorCol = useEditorStore((s) => s.cursorCol);
  const logsCount = useEditorStore((s) => s.logs.length);

  if (paneId === "code") {
    return (
      <span className="font-mono text-[9.5px] opacity-80 truncate">
        {activeFile ? `${activeFile} · ` : ""}Ln {cursorLine}, Col {cursorCol}
      </span>
    );
  }
  if (paneId === "blocks") {
    return <span className="font-mono text-[9.5px] opacity-80 shrink-0">{blocks.length}개</span>;
  }
  if (paneId === "inspector") {
    const b = selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined;
    if (!b) return null;
    return (
      <span className="font-mono text-[9.5px] opacity-80 shrink-0">
        L{b.start_line}
        {b.end_line !== b.start_line ? `–${b.end_line}` : ""}
      </span>
    );
  }
  if (paneId === "console" && logsCount > 0) {
    return <span className="font-mono text-[9.5px] opacity-80 shrink-0">({logsCount})</span>;
  }
  return null;
}

function PaneHeaderActions({ paneId }: { paneId: DockPaneId }) {
  const requestFocus = useUiOverlayStore((s) => s.requestFocus);
  const clearLogs = useEditorStore((s) => s.clearLogs);
  const wrap = useLayoutStore(s => s.wrapLines);

  if (paneId === "blocks") {
    return <BlockInsertMenuButton />;
  }
  if (paneId === "code") {
    return (
      <>
      <button type="button" className="win98-plain-btn ui-pane-hdr-btn" aria-label="자동 줄바꿈" title="자동 줄바꿈" aria-pressed={wrap}
        onClick={useLayoutStore.getState().toggleWrap}>↵</button>
      <button
        type="button"
        onClick={() => requestFocus("code-search")}
        aria-label="코드 찾기 열기"
        title="찾기 / 바꾸기 (Ctrl+F / Ctrl+H)"
        className="win98-plain-btn ui-pane-hdr-btn"
      >
        <SilkIcon name="find" size={14} />
      </button>
      </>
    );
  }
  if (paneId === "console") {
    return (
      <button
        type="button"
        onClick={clearLogs}
        aria-label="콘솔 로그 비우기"
        title="로그 비우기 (Ctrl+L)"
        className="win98-plain-btn ui-pane-hdr-btn"
      >
        <SilkIcon name="delete" size={11} />
      </button>
    );
  }
  return null;
}

export interface GenericDockRendererProps<P extends string> {
  controller: DockController<P>;
  renderBody: (paneId: P) => ReactNode;
  renderHeaderExtra?: (paneId: P) => ReactNode;
  renderHeaderActions?: (paneId: P) => ReactNode;
  ariaLabel?: string;
}

function SplitNodeView<P extends string>({
  node,
  controller,
  renderBody,
  renderHeaderExtra,
  renderHeaderActions,
}: {
  node: Extract<DockNode<P>, { type: "split" }>;
  controller: DockController<P>;
  renderBody: (paneId: P) => ReactNode;
  renderHeaderExtra?: (paneId: P) => ReactNode;
  renderHeaderActions?: (paneId: P) => ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sizePx, setSizePx] = useState(900);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const val = node.direction === "row" ? rect.width : rect.height;
      if (val > 0) setSizePx(val);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [node.direction]);

  const isRow = node.direction === "row";

  return (
    <div
      ref={containerRef}
      className={`w-full h-full min-w-0 min-h-0 flex ${isRow ? "flex-row" : "flex-col"} overflow-hidden`}
    >
      {node.children.map((child, idx) => {
        const pct = node.sizes[idx] ?? 100 / node.children.length;
        const nextChild = node.children[idx + 1];
        const minA = minPctForNodeWith(child, controller.meta);
        const minB = nextChild ? minPctForNodeWith(nextChild, controller.meta) : 12;
        const pairSum = nextChild ? pct + (node.sizes[idx + 1] ?? 100 / node.children.length) : 100;
        const basisStyle = {
          flex: `1 1 ${pct}%`,
          flexBasis: `${pct}%`,
          flexGrow: pct,
          minHeight: !isRow && child.type === "leaf" && (child.pane as string) === "timeline" ? 106 : undefined,
          flexShrink: 1,
        };
        return (
          <div key={child.id} className="contents">
            <div style={basisStyle} className="min-w-0 min-h-0 overflow-hidden flex flex-col">
              <DockNodeView
                node={child}
                controller={controller}
                renderBody={renderBody}
                renderHeaderExtra={renderHeaderExtra}
                renderHeaderActions={renderHeaderActions}
              />
            </div>
            {nextChild && (
              <SplitHandle
                orientation={isRow ? "vertical" : "horizontal"}
                value={Math.round(pct)}
                min={minA}
                max={Math.max(minA, Math.floor(pairSum - minB))}
                defaultValue={Math.round(pairSum / 2)}
                step={3}
                scalePxToValue={Math.max(1, sizePx / 100)}
                ariaLabel={`${isRow ? "좌우" : "상하"} 창 분할 크기 조절`}
                controlsId={child.id}
                onChange={(nextPct) => controller.resizeSplit(node.id, idx, nextPct)}
                onReset={() => controller.equalizeSplit(node.id)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function TabsNodeView<P extends string>({
  node,
  controller,
  renderBody,
  renderHeaderActions,
}: {
  node: Extract<DockNode<P>, { type: "tabs" }>;
  controller: DockController<P>;
  renderBody: (paneId: P) => ReactNode;
  renderHeaderActions?: (paneId: P) => ReactNode;
}) {
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const openSettings = useEditorStore((s) => s.openSettings);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const currentTabPane = node.panes.includes(node.activePane) ? node.activePane : node.panes[0];
  const prevTabPaneRef = useRef<P>(currentTabPane);
  const isGroupActive = node.panes.includes(controller.activePane);
  const canClose = listVisiblePanes(controller.tree).length > 1;

  useEffect(() => {
    if (prevTabPaneRef.current !== currentTabPane) {
      prevTabPaneRef.current = currentTabPane;
      playMotion(bodyRef.current, [{ opacity: 0.4 }, { opacity: 1 }], "quick");
    }
  }, [currentTabPane]);

  const buildMenuItems = (targetPane: P) => [
    {
      id: "detach-right",
      label: "현재 탭 오른쪽으로 분리",
      icon: "application_view_columns" as const,
      onSelect: () => controller.detachTab(targetPane, "right"),
    },
    {
      id: "detach-bottom",
      label: "현재 탭 아래로 분리",
      icon: "application_split" as const,
      onSelect: () => controller.detachTab(targetPane, "bottom"),
    },
    {
      id: "max-tab",
      label: "현재 창 최대화",
      shortcut: "Ctrl+Shift+M",
      icon: "application_side_expand" as const,
      onSelect: () => controller.toggleMaximize(targetPane),
    },
    { type: "separator" as const },
    {
      id: "tab-layout-settings",
      label: "작업 공간 배치 설정...",
      icon: "layout" as const,
      onSelect: () => openSettings("layout"),
    },
    {
      id: "close-tab",
      label: "현재 탭 닫기",
      icon: "cross" as const,
      disabled: !canClose,
      onSelect: () => controller.closePane(targetPane),
    },
  ];
  const menuItems = buildMenuItems(currentTabPane);

  return (
    <div
      data-dock-tabs-id={node.id}
      className={`ui-pane-frame w-full h-full min-w-0 min-h-0 flex flex-col overflow-hidden ${
        isGroupActive ? "is-active-pane" : ""
      }`}
    >
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openContextMenu({
            x: e.clientX,
            y: e.clientY,
            label: "탭 그룹 배치 메뉴",
            items: buildMenuItems(currentTabPane),
          });
        }}
        className="ui-pane-header shrink-0 h-[28px] px-1 flex items-center justify-between gap-1 select-none"
      >
        <div role="tablist" aria-label="도킹 탭 그룹" className="flex items-center gap-0.5 min-w-0 flex-1 overflow-x-auto">
          {node.panes.map((p, idx) => {
            const meta = controller.meta[p];
            const selected = p === currentTabPane;
            return (
              <button
                key={p}
                ref={(el) => {
                  tabRefs.current[p] = el;
                }}
                type="button"
                role="tab"
                draggable
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onDragStart={(e) => {
                  e.dataTransfer.setData(controller.mimeType, p);
                  e.dataTransfer.effectAllowed = "move";
                  controller.setDraggingPane(p);
                }}
                onDragEnd={() => controller.setDraggingPane(null)}
                onClick={() => {
                  controller.setActiveTab(node.id, p);
                  controller.setActivePane(p);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  controller.setActiveTab(node.id, p);
                  controller.setActivePane(p);
                  openContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    label: `${meta.title} 탭 메뉴`,
                    triggerEl: e.currentTarget,
                    items: buildMenuItems(p),
                  });
                }}
                onKeyDown={(e) => {
                  if (isImeComposing(e)) return;
                  const next = computeRovingIndex(idx, node.panes.length, e.key, { orientation: "horizontal", wrap: true });
                  if (next !== null) {
                    e.preventDefault();
                    const np = node.panes[next];
                    controller.setActiveTab(node.id, np);
                    controller.setActivePane(np);
                    tabRefs.current[np]?.focus();
                  }
                }}
                title={`${meta.title} — 드래그하여 분리/이동 · 우클릭: 배치 메뉴`}
                className={`win98-plain-btn ui-dock-tab ${selected ? "is-active" : ""}`}
              >
                <SilkIcon name={meta.icon} size={11} />
                <span className="truncate">{meta.shortTitle}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {renderHeaderActions?.(currentTabPane)}
          <button
            type="button"
            onClick={() => controller.detachTab(currentTabPane, "right")}
            aria-label="탭 분리"
            title="현재 탭을 별도 창으로 분리"
            className="win98-plain-btn ui-pane-hdr-btn"
          >
            ⬌
          </button>
          <button
            type="button"
            onClick={() => controller.toggleMaximize(currentTabPane)}
            aria-label="창 최대화"
            title="최대화 (Ctrl+Shift+M)"
            className="win98-plain-btn ui-pane-hdr-btn"
          >
            □
          </button>
          <MenuButton
            ariaLabel="탭 그룹 배치 메뉴"
            align="right"
            showCaret={false}
            label="⋮"
            items={menuItems}
            className="win98-plain-btn ui-pane-hdr-btn font-bold"
          />
          {canClose && (
            <button
              type="button"
              onClick={() => controller.closePane(currentTabPane)}
              aria-label="현재 탭 닫기"
              className="win98-plain-btn ui-pane-hdr-btn"
            >
              ×
            </button>
          )}
        </div>
      </div>

      <div ref={bodyRef} className="flex-1 min-w-0 min-h-0 overflow-hidden">
        <GenericPaneFrame<P> paneId={currentTabPane} controller={controller} hideHeader>
          {renderBody(currentTabPane)}
        </GenericPaneFrame>
      </div>
    </div>
  );
}

function DockNodeView<P extends string>({
  node,
  controller,
  renderBody,
  renderHeaderExtra,
  renderHeaderActions,
}: {
  node: DockNode<P>;
  controller: DockController<P>;
  renderBody: (paneId: P) => ReactNode;
  renderHeaderExtra?: (paneId: P) => ReactNode;
  renderHeaderActions?: (paneId: P) => ReactNode;
}) {
  if (node.type === "leaf") {
    return (
      <GenericPaneFrame<P>
        paneId={node.pane}
        controller={controller}
        headerExtra={renderHeaderExtra?.(node.pane)}
        headerActions={renderHeaderActions?.(node.pane)}
      >
        {renderBody(node.pane)}
      </GenericPaneFrame>
    );
  }
  if (node.type === "tabs") {
    return (
      <TabsNodeView<P>
        node={node}
        controller={controller}
        renderBody={renderBody}
        renderHeaderActions={renderHeaderActions}
      />
    );
  }
  return (
    <SplitNodeView<P>
      node={node}
      controller={controller}
      renderBody={renderBody}
      renderHeaderExtra={renderHeaderExtra}
      renderHeaderActions={renderHeaderActions}
    />
  );
}

interface NormalizedRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface DockMotionSnapshot<P extends string> {
  containerRect: NormalizedRect;
  paneRects: Map<P, NormalizedRect>;
  prevLocIds: Map<P, string>;
  prevVisible: Set<P>;
  prevSig: string;
}

function normalizeRect(rect: DOMRect, z: number): NormalizedRect {
  const left = rect.left / z;
  const top = rect.top / z;
  const width = rect.width / z;
  const height = rect.height / z;
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function collectPaneLocationIds<P extends string>(node: DockNode<P>, out: Map<P, string>): void {
  if (node.type === "leaf") {
    out.set(node.pane, node.id);
    return;
  }
  if (node.type === "tabs") {
    for (const p of node.panes) out.set(p, node.id);
    return;
  }
  for (const child of node.children) collectPaneLocationIds(child, out);
}

function dockStructureSignature<P extends string>(node: DockNode<P>): string {
  if (node.type === "leaf") return `L:${node.id}:${node.pane}`;
  if (node.type === "tabs") return `T:${node.id}:[${node.panes.join(",")}]`;
  return `S:${node.id}:${node.direction}:(${node.children.map(dockStructureSignature).join("|")})`;
}

function hasOpenModal(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector(".studio-modal-backdrop, dialog[open]"));
}

function measurePaneRect<P extends string>(
  container: HTMLElement,
  paneId: P,
  locMap: Map<P, string>,
  maximizedPane: P | null,
  z: number,
): NormalizedRect | null {
  const locId = locMap.get(paneId);
  let el: HTMLElement | null = null;
  if (maximizedPane === null && locId) {
    el = container.querySelector<HTMLElement>(`[data-dock-tabs-id="${CSS.escape(locId)}"]`);
  }
  if (!el) {
    el = container.querySelector<HTMLElement>(`[data-dock-pane="${CSS.escape(paneId)}"]`);
  }
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return normalizeRect(rect, z);
}

interface DockMotionHostProps<P extends string> {
  tree: DockNode<P>;
  maximizedPane: P | null;
  activePane: P;
  activePresetId: string | null;
  uiScale: number;
  lastMovedPane: { pane: P; token: number } | null;
  ariaLabel?: string;
  children: ReactNode;
}

class DockMotionHost<P extends string> extends Component<DockMotionHostProps<P>> {
  private containerEl: HTMLDivElement | null = null;
  private activeGhost: { el: HTMLDivElement; anim: Animation | null } | null = null;

  private setContainerRef = (el: HTMLDivElement | null) => {
    this.containerEl = el;
  };

  private cancelGhost() {
    if (!this.activeGhost) return;
    const { el, anim } = this.activeGhost;
    this.activeGhost = null;
    if (anim) {
      try {
        anim.cancel();
      } catch {
        // ignore finished animation
      }
    }
    el.remove();
  }

  private spawnGhost(oldRect: NormalizedRect, newRect: NormalizedRect) {
    this.cancelGhost();
    if (typeof document === "undefined") return;
    const ghost = document.createElement("div");
    ghost.className = "ui-dock-ghost";
    ghost.style.left = `${newRect.left}px`;
    ghost.style.top = `${newRect.top}px`;
    ghost.style.width = `${newRect.width}px`;
    ghost.style.height = `${newRect.height}px`;
    document.body.appendChild(ghost);

    const dx = oldRect.left - newRect.left;
    const dy = oldRect.top - newRect.top;
    const sx = oldRect.width / Math.max(1, newRect.width);
    const sy = oldRect.height / Math.max(1, newRect.height);

    const anim = playMotion(
      ghost,
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.22 },
        { transform: "translate(0px, 0px) scale(1, 1)", opacity: 0 },
      ],
      "move",
    );
    if (!anim) {
      ghost.remove();
      return;
    }
    const entry = { el: ghost, anim };
    this.activeGhost = entry;
    const cleanup = () => {
      if (this.activeGhost === entry) {
        this.activeGhost = null;
      }
      ghost.remove();
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  }

  componentWillUnmount() {
    this.cancelGhost();
  }

  getSnapshotBeforeUpdate(prevProps: DockMotionHostProps<P>): DockMotionSnapshot<P> | null {
    const prevSig = dockStructureSignature(prevProps.tree);
    const nextSig = dockStructureSignature(this.props.tree);
    const presetChangedWithNewTree =
      prevProps.activePresetId !== this.props.activePresetId &&
      this.props.activePresetId !== null &&
      prevProps.tree !== this.props.tree;
    if (
      prevSig === nextSig &&
      prevProps.maximizedPane === this.props.maximizedPane &&
      !presetChangedWithNewTree
    ) {
      return null;
    }
    const container = this.containerEl;
    if (!container) return null;
    const z = getCssZoomFactor();
    const containerRect = normalizeRect(container.getBoundingClientRect(), z);
    const prevLocIds = new Map<P, string>();
    collectPaneLocationIds(prevProps.tree, prevLocIds);
    const prevList = prevProps.maximizedPane ? [prevProps.maximizedPane] : listVisiblePanes(prevProps.tree);
    const prevVisible = new Set<P>(prevList);
    const paneRects = new Map<P, NormalizedRect>();
    for (const p of prevList) {
      const r = measurePaneRect(container, p, prevLocIds, prevProps.maximizedPane, z);
      if (r) paneRects.set(p, r);
    }
    return { containerRect, paneRects, prevLocIds, prevVisible, prevSig };
  }

  componentDidUpdate(
    prevProps: DockMotionHostProps<P>,
    _prevState: unknown,
    snapshot: DockMotionSnapshot<P> | null,
  ) {
    if (!snapshot) return;
    const container = this.containerEl;
    if (!container) return;

    // 1. Preset change (only when tree actually changed; skip if UI scale also changed)
    if (
      prevProps.activePresetId !== this.props.activePresetId &&
      this.props.activePresetId !== null &&
      prevProps.tree !== this.props.tree
    ) {
      if (Math.abs(prevProps.uiScale - this.props.uiScale) < 0.001) {
        playMotion(container, [{ opacity: 0.4 }, { opacity: 1 }], "fast");
      }
      return;
    }

    const z = getCssZoomFactor();
    const nextLocIds = new Map<P, string>();
    collectPaneLocationIds(this.props.tree, nextLocIds);
    const nextList = this.props.maximizedPane ? [this.props.maximizedPane] : listVisiblePanes(this.props.tree);
    const cRect = normalizeRect(container.getBoundingClientRect(), z);

    // 2. Pane added (only when neither state is maximized)
    if (!prevProps.maximizedPane && !this.props.maximizedPane) {
      const added = nextList.filter((p) => !snapshot.prevVisible.has(p));
      if (added.length > 0) {
        const motionLevel = typeof document !== "undefined" ? (document.documentElement.dataset.motion ?? "on") : "on";
        const reducedOrOff = motionLevel === "reduced" || motionLevel === "off";
        for (const pane of added) {
          const el = container.querySelector<HTMLElement>(`[data-dock-pane="${CSS.escape(pane)}"]`);
          if (!el) continue;
          if (reducedOrOff) {
            playMotion(el, [{ opacity: 0 }, { opacity: 1 }], "fast");
            continue;
          }
          const r = normalizeRect(el.getBoundingClientRect(), z);
          const d = (pane as string) === "console" ? 12 : 8;
          const gapLeft = Math.abs(r.left - cRect.left);
          const gapRight = Math.abs(cRect.right - r.right);
          const gapTop = Math.abs(r.top - cRect.top);
          const gapBottom = Math.abs(cRect.bottom - r.bottom);
          let fromTransform = `translateY(${d}px)`;
          if ((pane as string) === "console" || (gapBottom < 12 && r.width > r.height)) {
            fromTransform = `translateY(${d}px)`;
          } else {
            const minGap = Math.min(gapLeft, gapRight, gapTop, gapBottom);
            if (minGap === gapLeft) fromTransform = `translateX(-${d}px)`;
            else if (minGap === gapRight) fromTransform = `translateX(${d}px)`;
            else if (minGap === gapTop) fromTransform = `translateY(-${d}px)`;
            else fromTransform = `translateY(${d}px)`;
          }
          playMotion(
            el,
            [
              { opacity: 0, transform: fromTransform },
              { opacity: 1, transform: "translate(0, 0)" },
            ],
            "fast",
          );
        }
        return;
      }
    }

    // 3. Maximize / Restore
    if (prevProps.maximizedPane !== this.props.maximizedPane) {
      if (hasOpenModal() || motionMs("move") <= 0) return;
      const target = (this.props.maximizedPane ?? prevProps.maximizedPane)!;
      const oldRect = snapshot.paneRects.get(target);
      const newRect = measurePaneRect(container, target, nextLocIds, this.props.maximizedPane, z);
      if (oldRect && newRect) {
        this.spawnGhost(oldRect, newRect);
      }
      return;
    }

    // 4. Pane moved / swapped (prefer explicit source pane from layoutStore)
    const nextSig = dockStructureSignature(this.props.tree);
    if (!prevProps.maximizedPane && !this.props.maximizedPane && snapshot.prevSig !== nextSig) {
      if (hasOpenModal() || motionMs("move") <= 0) return;
      if (this.props.lastMovedPane && this.props.lastMovedPane.token !== prevProps.lastMovedPane?.token) {
        const movedPane = this.props.lastMovedPane.pane;
        const oldRect = snapshot.paneRects.get(movedPane);
        const newRect = measurePaneRect(container, movedPane, nextLocIds, null, z);
        if (oldRect && newRect) {
          this.spawnGhost(oldRect, newRect);
        }
        return;
      }
      const candidates: Array<{ pane: P; oldRect: NormalizedRect; newRect: NormalizedRect; dist: number }> = [];
      for (const pane of nextList) {
        if (!snapshot.prevVisible.has(pane)) continue;
        if (snapshot.prevLocIds.get(pane) === nextLocIds.get(pane)) continue;
        const oldRect = snapshot.paneRects.get(pane);
        const newRect = measurePaneRect(container, pane, nextLocIds, null, z);
        if (!oldRect || !newRect) continue;
        const oldCx = oldRect.left + oldRect.width / 2;
        const oldCy = oldRect.top + oldRect.height / 2;
        const newCx = newRect.left + newRect.width / 2;
        const newCy = newRect.top + newRect.height / 2;
        const dist = Math.hypot(newCx - oldCx, newCy - oldCy);
        const totalDelta =
          Math.abs(oldRect.left - newRect.left) +
          Math.abs(oldRect.top - newRect.top) +
          Math.abs(oldRect.width - newRect.width) +
          Math.abs(oldRect.height - newRect.height);
        if (totalDelta > 4) {
          candidates.push({ pane, oldRect, newRect, dist });
        }
      }
      if (candidates.length === 0) return;
      let chosen = candidates[0];
      if (candidates.length > 1) {
        let maxDist = 0;
        for (const c of candidates) {
          if (c.dist > maxDist) {
            maxDist = c.dist;
            chosen = c;
          }
        }
        const activeCand = candidates.find((c) => c.pane === this.props.activePane);
        if (activeCand && activeCand.dist >= maxDist * 0.8) {
          chosen = activeCand;
        }
      }
      this.spawnGhost(chosen.oldRect, chosen.newRect);
    }
  }

  render() {
    return (
      <div
        ref={this.setContainerRef}
        className="flex-1 min-w-0 min-h-0 overflow-hidden p-0.5"
        aria-label={this.props.ariaLabel}
      >
        {this.props.children}
      </div>
    );
  }
}

export function GenericDockRenderer<P extends string>({
  controller,
  renderBody,
  renderHeaderExtra,
  renderHeaderActions,
  ariaLabel,
}: GenericDockRendererProps<P>) {
  return (
    <DockMotionHost<P>
      tree={controller.tree}
      maximizedPane={controller.maximizedPane}
      activePane={controller.activePane}
      activePresetId={controller.activePresetId}
      uiScale={controller.uiScale}
      lastMovedPane={controller.lastMovedPane}
      ariaLabel={ariaLabel}
    >
      {controller.maximizedPane ? (
        <GenericPaneFrame<P>
          paneId={controller.maximizedPane}
          controller={controller}
          headerExtra={renderHeaderExtra?.(controller.maximizedPane)}
          headerActions={renderHeaderActions?.(controller.maximizedPane)}
        >
          {renderBody(controller.maximizedPane)}
        </GenericPaneFrame>
      ) : (
        <DockNodeView<P>
          node={controller.tree}
          controller={controller}
          renderBody={renderBody}
          renderHeaderExtra={renderHeaderExtra}
          renderHeaderActions={renderHeaderActions}
        />
      )}
    </DockMotionHost>
  );
}

export function DockRenderer() {
  const controller = useScenarioDockController();
  return (
    <GenericDockRenderer<DockPaneId>
      controller={controller}
      renderBody={renderPaneBody}
      renderHeaderExtra={(paneId) => <PaneHeaderExtras paneId={paneId} />}
      renderHeaderActions={(paneId) => <PaneHeaderActions paneId={paneId} />}
    />
  );
}
