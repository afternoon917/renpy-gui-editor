import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "@dagrejs/dagre";
import { isImeComposing, isTextInputElement } from "../lib/a11y";
import { getThemeMeta } from "../lib/themes";
import type { FlowNode } from "../lib/types";
import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";

type FlowNodeData = FlowNode & Record<string, unknown>;

function LabelNode({ data }: NodeProps<Node<FlowNodeData>>) {
  return (
    <div className="window w-[220px] cursor-pointer shadow-md">
      <Handle type="target" position={Position.Top} className="!bg-[var(--ui-accent)] !w-2 !h-2 !border-[var(--ui-surface)]" />
      <div
        className={`title-bar !py-[2px] !px-[5px] ${
          data.missing
            ? "!bg-gradient-to-r !from-[#800000] !to-[#c00000] !text-white"
            : data.is_entry
              ? ""
              : "inactive !bg-[var(--ui-subbar-bg)] !text-[var(--ui-subbar-text)]"
        }`}
      >
        <div
          className={`title-bar-text flex items-center gap-1 text-[11px] truncate ${
            data.missing ? "!text-white" : data.is_entry ? "" : "!text-[var(--ui-subbar-text)]"
          }`}
        >
          <SilkIcon name={data.missing ? "exclamation" : data.is_entry ? "flag_green" : "flag_purple"} size={12} />
          <span className="truncate font-mono">{data.label_name}</span>
        </div>
      </div>
      <div className="window-body !m-0 p-2 bg-[var(--ui-surface)] text-[var(--ui-text)] space-y-1">
        <div className="text-[10px] ui-muted font-mono">
          {data.file} · L{data.line} · 대사 {data.dialogue_count}줄
        </div>
        {data.preview_text && (
          <div className="text-[10px] leading-snug bg-[var(--ui-inset-bg)] text-[var(--ui-text)] win98-inset p-1 line-clamp-2">
            {data.preview_text}
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-[var(--ui-success)] !w-2 !h-2 !border-[var(--ui-surface)]" />
    </div>
  );
}

const nodeTypes = { labelNode: LabelNode };

function FlowGraphInner() {
  const { graph, uiTheme, openFile, refreshGraph, setWorkspace, setStatus } = useEditorStore();
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const themeMeta = getThemeMeta(uiTheme);
  const isDark = themeMeta.isDark;

  const { nodes, edges } = useMemo(() => {
    if (!graph) return { nodes: [] as Node<FlowNodeData>[], edges: [] as Edge[] };

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: "TB", nodesep: 120, ranksep: 125 });

    graph.nodes.forEach((n) => g.setNode(n.id, { width: 220, height: 96 }));
    graph.edges.forEach((e) => g.setEdge(e.source, e.target));
    dagre.layout(g);

    const rfNodes: Node<FlowNodeData>[] = graph.nodes.map((n) => {
      const pos = g.node(n.id);
      return {
        id: n.id,
        type: "labelNode",
        width: 220,
        height: 96,
        position: { x: (pos?.x ?? 0) - 110, y: (pos?.y ?? 0) - 48 },
        data: n as FlowNodeData,
      };
    });

    const compactLabel = (raw: string | null, kind: string): string | undefined => {
      const text = raw ?? (kind === "call" ? "call" : "");
      if (!text) return undefined;
      return text.length > 16 ? `${text.slice(0, 15)}…` : text;
    };

    const edgeColor = (e: { broken: boolean; kind: string }) => {
      if (e.broken) return isDark ? "#f87171" : "#c00000";
      if (e.kind === "call") return isDark ? "#5eead4" : "#008080";
      if (e.kind === "menu") return isDark ? "#fbbf24" : "#b05000";
      return isDark ? "#67c8ff" : "#000080";
    };

    const rfEdges: Edge[] = graph.edges.map((e) => {
      const stroke = edgeColor(e);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: compactLabel(e.label, e.kind),
        labelShowBg: true,
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 0,
        animated: e.kind === "menu",
        style: {
          stroke,
          strokeWidth: 2,
          strokeDasharray: e.kind === "call" ? "5 4" : undefined,
        },
        labelStyle: { fill: isDark ? "#fde68a" : "#000000", fontSize: 10, fontWeight: 700 },
        labelBgStyle: {
          fill: isDark ? "#1e2636" : "#ffffe1",
          fillOpacity: 1,
          stroke: isDark ? "#64748b" : "#000000",
          strokeWidth: 1,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
        },
      };
    });

    return { nodes: rfNodes, edges: rfEdges };
  }, [graph, isDark]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e) || isTextInputElement(e.target)) return;
    if (e.key.toLowerCase() === "f" || e.key === "0") {
      e.preventDefault();
      void fitView({ duration: 200 });
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      void zoomIn();
    } else if (e.key === "-") {
      e.preventDefault();
      void zoomOut();
    } else if (e.key.toLowerCase() === "r") {
      e.preventDefault();
      void refreshGraph();
    }
  };

  return (
    <div
      tabIndex={0}
      data-pane-region="graph"
      data-pane-focus
      aria-label="전체 프로젝트 분기 플로우차트"
      onKeyDown={onKeyDown}
      className="flex-1 flex flex-col min-h-0 bg-[var(--ui-bg)] p-1 gap-1 outline-none"
    >
      <div className="win98-raised px-2 py-1 flex items-center justify-between gap-2 shrink-0 text-[11px]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-bold text-[var(--ui-accent)] inline-flex items-center gap-1 shrink-0">
            <SilkIcon name="chart_organisation" size={14} />
            분기 플로우차트
          </span>
          <span className="ui-muted shrink-0">노드 {graph?.nodes.length ?? 0} · 연결 {graph?.edges.length ?? 0}</span>
          <span className="hidden md:inline-flex items-center gap-2 text-[10px]">
            <span><i className="w-3 h-0.5 inline-block align-middle mr-0.5" style={{ backgroundColor: isDark ? "#67c8ff" : "#000080" }} />jump</span>
            <span><i className="w-3 h-0.5 border-t-2 border-dashed inline-block align-middle mr-0.5" style={{ borderColor: isDark ? "#5eead4" : "#008080" }} />call</span>
            <span><i className="w-3 h-0.5 inline-block align-middle mr-0.5" style={{ backgroundColor: isDark ? "#fbbf24" : "#b05000" }} />menu</span>
            <span><i className="w-3 h-0.5 inline-block align-middle mr-0.5" style={{ backgroundColor: isDark ? "#f87171" : "#c00000" }} />깨진 점프</span>
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden lg:inline text-[10px] ui-muted font-mono">F 맞춤 · +/- 확대 · R 새로고침</span>
          <button type="button" className="win98-btn-compact" onClick={() => void fitView({ duration: 200 })}>
            맞춤 (F)
          </button>
          <button type="button" className="win98-btn-compact" onClick={() => void refreshGraph()}>
            <SilkIcon name="arrow_refresh" size={12} /> 새로고침
          </button>
        </div>
      </div>

      {graph && graph.warnings.length > 0 && (
        <div className="px-2 py-1 ui-tip text-[11px] flex items-center gap-1.5 shrink-0 overflow-x-auto">
          <SilkIcon name="error" size={14} />
          <b className="text-[var(--ui-danger)]">경고 {graph.warnings.length}건:</b>
          {graph.warnings.map((w, i) => (
            <button key={i} type="button" className="win98-btn-compact !min-h-[19px] text-[10px]" onClick={() => void openFile(w.file, w.line)}>
              {w.message} ({w.file}:L{w.line})
            </button>
          ))}
        </div>
      )}

      <div className="win98-inset flex-1 min-h-0" style={{ backgroundColor: "var(--ui-graph-bg)" }}>
        <ReactFlow<Node<FlowNodeData>, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          colorMode={isDark ? "dark" : "light"}
          onNodeClick={(_e, node) => {
            if (!node.data.missing) void openFile(node.data.file, node.data.line);
          }}
          onNodeContextMenu={(e, node) => {
            e.preventDefault();
            e.stopPropagation();
            const d = node.data;
            openContextMenu({
              x: e.clientX,
              y: e.clientY,
              label: `${d.label_name} 노드 메뉴`,
              items: [
                {
                  id: "fn-open",
                  label: `라벨 코드 열기 (${d.file}:L${d.line})`,
                  icon: "bullet_go",
                  disabled: d.missing,
                  onSelect: () => {
                    if (!d.missing) void openFile(d.file, d.line);
                  },
                },
                {
                  id: "fn-copy",
                  label: `jump ${d.label_name} 복사`,
                  icon: "page_copy",
                  onSelect: () => {
                    const txt = `jump ${d.label_name}`;
                    void navigator.clipboard?.writeText(txt).catch(() => {});
                    setStatus(`복사됨: ${txt}`);
                  },
                },
                { type: "separator" },
                { id: "fn-fit", label: "화면 맞춤", shortcut: "F", icon: "zoom", onSelect: () => void fitView({ duration: 200 }) },
                { id: "fn-refresh", label: "그래프 새로고침", shortcut: "R", icon: "arrow_refresh", onSelect: () => void refreshGraph() },
              ],
            });
          }}
          onPaneContextMenu={(e) => {
            e.preventDefault();
            openContextMenu({
              x: e.clientX,
              y: e.clientY,
              label: "플로우차트 메뉴",
              items: [
                { id: "fg-fit", label: "화면에 맞추기", shortcut: "F", icon: "zoom", onSelect: () => void fitView({ duration: 200 }) },
                { id: "fg-zin", label: "확대", shortcut: "+", icon: "zoom_in", onSelect: () => void zoomIn() },
                { id: "fg-zout", label: "축소", shortcut: "-", icon: "zoom_out", onSelect: () => void zoomOut() },
                { id: "fg-refresh", label: "새로고침", shortcut: "R", icon: "arrow_refresh", onSelect: () => void refreshGraph() },
                { type: "separator" },
                { id: "fg-editor", label: "편집 화면으로 이동", shortcut: "Ctrl+1", icon: "application_split", onSelect: () => setWorkspace("editor") },
              ],
            });
          }}
        >
          <Background color={isDark ? "#2d3a52" : "#9aa0a6"} gap={20} />
          <Controls />
          <MiniMap
            pannable
            zoomable
            bgColor={isDark ? "#151c27" : "#efefef"}
            maskColor={isDark ? "rgba(1, 170, 255, 0.14)" : "rgba(0, 0, 128, 0.12)"}
            nodeStrokeColor={isDark ? "#cbd5e1" : "#000000"}
            nodeStrokeWidth={2}
            style={{ width: 150, height: 100, border: "1px solid var(--ui-border-strong)" }}
            nodeColor={(n) => {
              const d = n.data as FlowNodeData | undefined;
              if (d?.missing) return isDark ? "#f87171" : "#c00000";
              if (d?.is_entry) return isDark ? "#01aaff" : "#000080";
              return isDark ? "#64748b" : "#6b7280";
            }}
          />
        </ReactFlow>
      </div>
    </div>
  );
}

export function FlowGraphView() {
  return (
    <ReactFlowProvider>
      <FlowGraphInner />
    </ReactFlowProvider>
  );
}
