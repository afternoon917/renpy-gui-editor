import { useEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing } from "../../lib/a11y";
import {
  type DockNode,
  type DockPaneId,
  listVisiblePanes,
  minPctForNode,
  PANE_META,
} from "../../lib/dockLayout";
import { useEditorStore } from "../../store/editorStore";
import { useLayoutStore } from "../../store/layoutStore";
import { useUiOverlayStore } from "../../store/uiOverlayStore";
import { AssetSidebar } from "../AssetSidebar";
import { CodeEditor } from "../CodeEditor";
import { InspectorPanel } from "../InspectorPanel";
import { ConsolePane } from "../RunConsole";
import { ScenarioBlockList } from "../ScenarioBlockList";
import { ScenePreview } from "../ScenePreview";
import { SceneTimeline } from "../SceneTimeline";
import { SilkIcon } from "../SilkIcon";
import { MenuButton } from "../ui/MenuButton";
import { SplitHandle } from "../ui/SplitHandle";
import { PaneFrame, RENPY_DOCK_PANE_MIME } from "./PaneFrame";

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
  const maximized = useLayoutStore((s) => s.maximizedPane === "preview");
  const toggleMaximize = useLayoutStore((s) => s.toggleMaximizePane);
  if (paneId === "preview") {
    return <button type="button" className="win98-plain-btn px-1 ui-row-hover" title="장면 크기 전환 (더블클릭)"
      onClick={() => toggleMaximize("preview")}>{maximized ? "복원" : "확대"}</button>;
  }

  if (paneId === "code") {
    return (
      <>
      <button className="win98-plain-btn ui-pane-hdr-btn" aria-label="자동 줄바꿈" title="자동 줄바꿈" aria-pressed={wrap}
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

function SplitNodeView({ node }: { node: Extract<DockNode, { type: "split" }> }) {
  const resizeDockSplit = useLayoutStore((s) => s.resizeDockSplit);
  const equalizeDockSplit = useLayoutStore((s) => s.equalizeDockSplit);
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
        const minA = minPctForNode(child);
        const minB = nextChild ? minPctForNode(nextChild) : 12;
        const pairSum = nextChild ? pct + (node.sizes[idx + 1] ?? 100 / node.children.length) : 100;
        // Reserve small handle size via flex-grow on last or pure calc
        const basisStyle = {
          flex: `1 1 ${pct}%`,
          flexBasis: `${pct}%`,
          flexGrow: pct,
          minHeight: !isRow && child.type === "leaf" && child.pane === "timeline" ? 106 : undefined,
          flexShrink: 1,
        };
        return (
          <div key={child.id} className={`contents`}>
            <div style={basisStyle} className="min-w-0 min-h-0 overflow-hidden flex flex-col">
              <DockNodeView node={child} />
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
                onChange={(nextPct) => resizeDockSplit(node.id, idx, nextPct)}
                onReset={() => equalizeDockSplit(node.id)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function TabsNodeView({ node }: { node: Extract<DockNode, { type: "tabs" }> }) {
  const dockTree = useLayoutStore((s) => s.dockTree);
  const setActiveDockTab = useLayoutStore((s) => s.setActiveDockTab);
  const detachDockTab = useLayoutStore((s) => s.detachDockTab);
  const closePane = useLayoutStore((s) => s.closePane);
  const toggleMaximizePane = useLayoutStore((s) => s.toggleMaximizePane);
  const setActivePane = useUiOverlayStore((s) => s.setActivePane);
  const activePane = useUiOverlayStore((s) => s.activePane);
  const setDraggingDockPane = useUiOverlayStore((s) => s.setDraggingDockPane);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const openSettings = useEditorStore((s) => s.openSettings);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const currentTabPane = node.panes.includes(node.activePane) ? node.activePane : node.panes[0];
  const isGroupActive = node.panes.includes(activePane);
  const canClose = listVisiblePanes(dockTree).length > 1;

  const buildMenuItems = (targetPane: DockPaneId) => [
    {
      id: "detach-right",
      label: "현재 탭 오른쪽으로 분리",
      icon: "application_view_columns" as const,
      onSelect: () => detachDockTab(targetPane, "right"),
    },
    {
      id: "detach-bottom",
      label: "현재 탭 아래로 분리",
      icon: "application_split" as const,
      onSelect: () => detachDockTab(targetPane, "bottom"),
    },
    {
      id: "max-tab",
      label: "현재 창 최대화",
      shortcut: "Ctrl+Shift+M",
      icon: "application_side_expand" as const,
      onSelect: () => toggleMaximizePane(targetPane),
    },
    { type: "separator" as const },
    {
      id: "tab-layout-settings",
      label: "화면 · 레이아웃 설정...",
      icon: "layout" as const,
      onSelect: () => openSettings("layout"),
    },
    {
      id: "close-tab",
      label: "현재 탭 닫기",
      icon: "cross" as const,
      disabled: !canClose,
      onSelect: () => closePane(targetPane),
    },
  ];
  const menuItems = buildMenuItems(currentTabPane);

  return (
    <div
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
        className="ui-pane-header shrink-0 h-[25px] px-1 flex items-center justify-between gap-1 select-none"
      >
        <div role="tablist" aria-label="도킹 탭 그룹" className="flex items-center gap-0.5 min-w-0 flex-1 overflow-x-auto">
          {node.panes.map((p, idx) => {
            const meta = PANE_META[p];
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
                  e.dataTransfer.setData(RENPY_DOCK_PANE_MIME, p);
                  e.dataTransfer.effectAllowed = "move";
                  setDraggingDockPane(p);
                }}
                onDragEnd={() => setDraggingDockPane(null)}
                onClick={() => {
                  setActiveDockTab(node.id, p);
                  setActivePane(p);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setActiveDockTab(node.id, p);
                  setActivePane(p);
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
                    setActiveDockTab(node.id, np);
                    setActivePane(np);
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
          <button
            type="button"
            onClick={() => detachDockTab(currentTabPane, "right")}
            aria-label="탭 분리"
            title="현재 탭을 별도 창으로 분리"
            className="win98-plain-btn ui-pane-hdr-btn"
          >
            ⬌
          </button>
          <button
            type="button"
            onClick={() => toggleMaximizePane(currentTabPane)}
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
              onClick={() => closePane(currentTabPane)}
              aria-label="현재 탭 닫기"
              className="win98-plain-btn ui-pane-hdr-btn"
            >
              ×
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0 min-h-0 overflow-hidden">
        <PaneFrame paneId={currentTabPane} hideHeader>
          {renderPaneBody(currentTabPane)}
        </PaneFrame>
      </div>
    </div>
  );
}

function DockNodeView({ node }: { node: DockNode }) {
  if (node.type === "leaf") {
    return (
      <PaneFrame
        paneId={node.pane}
        headerExtra={<PaneHeaderExtras paneId={node.pane} />}
        headerActions={<PaneHeaderActions paneId={node.pane} />}
      >
        {renderPaneBody(node.pane)}
      </PaneFrame>
    );
  }
  if (node.type === "tabs") {
    return <TabsNodeView node={node} />;
  }
  return <SplitNodeView node={node} />;
}

export function DockRenderer() {
  const dockTree = useLayoutStore((s) => s.dockTree);
  const maximizedPane = useLayoutStore((s) => s.maximizedPane);

  if (maximizedPane) {
    return (
      <div className="flex-1 min-w-0 min-h-0 overflow-hidden p-0.5">
        <PaneFrame
          paneId={maximizedPane}
          headerExtra={<PaneHeaderExtras paneId={maximizedPane} />}
          headerActions={<PaneHeaderActions paneId={maximizedPane} />}
        >
          {renderPaneBody(maximizedPane)}
        </PaneFrame>
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 min-h-0 overflow-hidden p-0.5">
      <DockNodeView node={dockTree} />
    </div>
  );
}
