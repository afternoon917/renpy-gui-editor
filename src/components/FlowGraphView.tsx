import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  type Viewport,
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
type FlowEdgeData = {
  fullLabel: string | null;
  kind: string;
  sourceName: string;
  targetName: string;
  file: string;
  line: number;
  broken: boolean;
};

function LabelNode({ data }: NodeProps<Node<FlowNodeData>>) {
  if (data.is_ending) {
    return (
      <div
        title={`${data.preview_text}\n(${data.file} · L${data.line} — 더블클릭하여 코드 열기)`}
        className="flow-end-card window w-[200px] cursor-pointer border-[var(--ui-border-strong)]"
      >
        <Handle type="target" position={Position.Top} className="!bg-[var(--ui-danger)] !w-2 !h-2 !border-[var(--ui-surface)]" />
        <div className="title-bar !py-[2px] !px-[6px] inactive !bg-[var(--ui-subbar-bg)] !text-[var(--ui-subbar-text)]">
          <div className="title-bar-text flex items-center justify-between gap-2 w-full text-[10.5px] !text-[var(--ui-subbar-text)]">
            <span className="inline-flex items-center gap-1 font-bold">
              <SilkIcon name="flag_red" size={11} />
              <span>END</span>
            </span>
            <span className="font-mono text-[10px] opacity-90">L{data.line}</span>
          </div>
        </div>
        <div className="window-body !m-0 px-2 py-1.5 bg-[var(--ui-card-bg)] text-[var(--ui-text)]">
          <div className="text-[11px] leading-[1.4] line-clamp-2 overflow-hidden break-words">
            {data.preview_text}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div title="클릭하여 연결 강조 · 더블클릭하여 코드 열기" className="window w-[220px] cursor-pointer">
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
          <div
            title={data.preview_text}
            className="mt-1 text-[11px] leading-[1.4] text-[var(--ui-text)] line-clamp-2 overflow-hidden break-words"
          >
            {data.preview_text}
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-[var(--ui-success)] !w-2 !h-2 !border-[var(--ui-surface)]" />
    </div>
  );
}

const nodeTypes = { labelNode: LabelNode };

const viewports = new Map<string, Viewport>();

function FlowGraphInner() {
  const { graph, activeFile, cursorLine, projectIndex, uiTheme, openFile, refreshGraph, setWorkspace, setStatus } = useEditorStore();
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const { fitView, zoomIn, zoomOut, setViewport } = useReactFlow();
  const project = projectIndex?.root_path ?? "";
  const prevProjectRef = useRef(project);
  const [initial] = useState(() => viewports.get(project));
  const [scale, setScale] = useState(initial?.zoom ?? 1);
  const [selection, setSelection] = useState<string>();
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [focusedEdgeId, setFocusedEdgeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (prevProjectRef.current === project) return;
    prevProjectRef.current = project;
    setSelection(undefined);
    setSelectedEdgeId(null);
    setFocusedEdgeId(null);
    setHoveredEdgeId(null);
    setQuery("");
    const saved = viewports.get(project);
    if (saved) {
      setScale(saved.zoom);
      void setViewport(saved);
    } else {
      setScale(1);
      void fitView({ duration: 200 });
    }
  }, [project, fitView, setViewport]);
  const current = graph?.nodes.filter(n => n.file === activeFile && n.line <= cursorLine && !n.missing && !n.is_ending)
    .sort((a,b) => b.line - a.line)[0]?.id;
  const selected = selection ?? current;
  const center = (id: string) => {
    setSelection(id);
    void fitView({ nodes: [{ id }], maxZoom: 1.4, duration: 200 });
  };
  const themeMeta = getThemeMeta(uiTheme);
  const isDark = themeMeta.isDark;

  const { nodes, edges } = useMemo(() => {
    if (!graph) return { nodes: [] as Node<FlowNodeData>[], edges: [] as Edge<FlowEdgeData>[] };

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: "TB", nodesep: 120, ranksep: 125 });

    graph.nodes.forEach((n) =>
      g.setNode(n.id, { width: n.is_ending ? 200 : 220, height: n.is_ending ? 74 : 104 }),
    );
    graph.edges.forEach((e) => g.setEdge(e.source, e.target));
    dagre.layout(g);

    const rfNodes: Node<FlowNodeData>[] = graph.nodes.map((n) => {
      const w = n.is_ending ? 200 : 220;
      const h = n.is_ending ? 74 : 104;
      const pos = g.node(n.id);
      return {
        id: n.id,
        type: "labelNode",
        width: w,
        height: h,
        position: { x: (pos?.x ?? 0) - w / 2, y: (pos?.y ?? 0) - h / 2 },
        data: n as FlowNodeData,
      };
    });

    const compactLabel = (raw: string | null, kind: string): string | undefined => {
      const text = raw ?? (kind === "call" ? "call" : "");
      if (!text) return undefined;
      // 한글·한자·전각은 두 칸으로 센다. 글자 수로만 자르면 한글 라벨이 옆 라벨을 덮는다.
      const LIMIT = 28;
      let cells = 0;
      let out = "";
      for (const ch of text) {
        cells += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/.test(ch) ? 2 : 1;
        if (cells > LIMIT) return `${out.trimEnd()}…`;
        out += ch;
      }
      return text;
    };

    const edgeColor = (e: { broken: boolean; kind: string }) => {
      if (e.broken) return isDark ? "#f87171" : "#c00000";
      if (e.kind === "return") return isDark ? "#94a3b8" : "#64748b";
      if (e.kind === "call") return isDark ? "#5eead4" : "#008080";
      if (e.kind === "menu") return isDark ? "#fbbf24" : "#b05000";
      return isDark ? "#67c8ff" : "#000080";
    };

    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    const rfEdges: Edge<FlowEdgeData>[] = graph.edges.map((e) => {
      const stroke = edgeColor(e);
      const srcNode = nodeById.get(e.source);
      const dstNode = nodeById.get(e.target);
      const sourceName = srcNode?.label_name ?? e.source;
      const targetName = dstNode?.label_name ?? e.target;
      const data: FlowEdgeData = {
        fullLabel: e.label,
        kind: e.kind,
        sourceName,
        targetName,
        file: srcNode?.file ?? "",
        line: e.line,
        broken: e.broken,
      };
      const ariaLabel = e.label
        ? `선택지 "${e.label}" → ${targetName}`
        : `${e.kind}: ${sourceName} → ${targetName}`;
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: compactLabel(e.label, e.kind),
        ariaLabel,
        data,
        labelShowBg: true,
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 4,
        animated: e.kind === "menu",
        style: {
          stroke,
          strokeWidth: 2,
          strokeDasharray: e.kind === "call" ? "5 4" : e.kind === "return" ? "4 3" : undefined,
        },
        labelStyle: { fill: "var(--ui-text)", fontSize: 10.5, fontWeight: 600 },
        labelBgStyle: {
          fill: "var(--ui-surface)",
          fillOpacity: 1,
          stroke: "var(--ui-border-strong)",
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

  const rfNodes = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        selected: selected === n.id,
        className: current === n.id ? "editing-label" : "",
      })),
    [nodes, selected, current],
  );
  const rfEdges = useMemo(
    () =>
      edges.map((edge) => {
        const emphasize =
          edge.id === selectedEdgeId ||
          edge.id === focusedEdgeId ||
          edge.id === hoveredEdgeId ||
          (selected && [edge.source, edge.target].includes(selected));
        return emphasize ? { ...edge, style: { ...edge.style, strokeWidth: 4 } } : edge;
      }),
    [edges, selectedEdgeId, focusedEdgeId, hoveredEdgeId, selected],
  );

  const activeEdge = edges.find((e) => e.id === (selectedEdgeId ?? focusedEdgeId ?? hoveredEdgeId)) ?? null;
  const activeNode =
    !activeEdge && selected ? graph?.nodes.find((n) => n.id === selected) ?? null : null;
  const edgeKindBadge = (d: FlowEdgeData) => {
    if (d.broken) return "깨진 점프";
    if (d.kind === "menu") return "선택지";
    if (d.kind === "call") return "call";
    if (d.kind === "return") return "종료";
    return "jump";
  };

  useEffect(() => {
    if (!graph || !prevProjectRef.current) return;
    if (!viewports.has(prevProjectRef.current)) {
      const id = window.requestAnimationFrame(() => void fitView({ duration: 150 }));
      return () => window.cancelAnimationFrame(id);
    }
  }, [graph, fitView]);

  const matches = nodes.filter(n => n.data.label_name.toLowerCase().includes(query.trim().toLowerCase()));
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e) || isTextInputElement(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const targetEl = e.target instanceof Element ? e.target : null;
    const edgeEl = targetEl?.closest(".react-flow__edge[data-id]") ?? null;
    const nodeEl = targetEl?.closest(".react-flow__node[data-id]") ?? null;
    if (edgeEl && (e.key === "Enter" || e.key === " ")) {
      const edgeId = edgeEl.getAttribute("data-id");
      if (edgeId) {
        e.preventDefault();
        e.stopPropagation();
        if (selectedEdgeId !== edgeId) {
          setSelectedEdgeId(edgeId);
          setFocusedEdgeId(edgeId);
          setSelection(undefined);
        } else {
          const selEdge = edges.find((ed) => ed.id === edgeId);
          if (selEdge?.data?.file && selEdge.data.line) {
            void openFile(selEdge.data.file, selEdge.data.line);
          }
        }
        return;
      }
    }
    if (nodeEl && e.key === "Enter") {
      const nodeId = nodeEl.getAttribute("data-id");
      if (nodeId) {
        e.preventDefault();
        e.stopPropagation();
        if (selection !== nodeId) {
          setSelection(nodeId);
          setSelectedEdgeId(null);
          setFocusedEdgeId(null);
        } else {
          const nd = graph?.nodes.find((n) => n.id === nodeId);
          if (nd && !nd.missing) {
            void openFile(nd.file, nd.line);
          }
        }
        return;
      }
    }
    if (e.key === "Escape" && (selectedEdgeId || focusedEdgeId || selection)) {
      e.preventDefault();
      setSelectedEdgeId(null);
      setFocusedEdgeId(null);
      setSelection(undefined);
      return;
    }
    if (e.key === "Enter" && selectedEdgeId) {
      const selEdge = edges.find((ed) => ed.id === selectedEdgeId);
      if (selEdge?.data?.file && selEdge.data.line) {
        e.preventDefault();
        void openFile(selEdge.data.file, selEdge.data.line);
        return;
      }
    }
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
      aria-label="전체 프로젝트 분기"
      onKeyDown={onKeyDown}
      className="flex-1 flex flex-col min-h-0 bg-[var(--ui-bg)] p-1 gap-1 outline-none"
    >
      <div className="win98-raised px-2 py-1 flex flex-wrap items-center justify-between gap-2 shrink-0 text-[11px]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-bold text-[var(--ui-accent)] inline-flex items-center gap-1 shrink-0">
            <SilkIcon name="chart_organisation" size={14} />
            분기
          </span>
          <span className="ui-muted shrink-0">노드 {graph?.nodes.length ?? 0} · 연결 {graph?.edges.length ?? 0}</span>
          <span className="hidden md:inline-flex items-center gap-2 text-[10px]">
            <span><i className="w-3 h-0.5 inline-block align-middle mr-0.5" style={{ backgroundColor: isDark ? "#67c8ff" : "#000080" }} />jump</span>
            <span><i className="w-3 h-0.5 border-t-2 border-dashed inline-block align-middle mr-0.5" style={{ borderColor: isDark ? "#5eead4" : "#008080" }} />call</span>
            <span><i className="w-3 h-0.5 inline-block align-middle mr-0.5" style={{ backgroundColor: isDark ? "#fbbf24" : "#b05000" }} />menu</span>
            <span><i className="w-3 h-0.5 border-t-2 border-dashed inline-block align-middle mr-0.5" style={{ borderColor: isDark ? "#94a3b8" : "#64748b" }} />종료</span>
            <span><i className="w-3 h-0.5 inline-block align-middle mr-0.5" style={{ backgroundColor: isDark ? "#f87171" : "#c00000" }} />깨진 점프</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input type="search" className="w-32 h-6 px-1" aria-label="라벨 검색" placeholder="라벨 검색 ↵"
            value={query} onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !isImeComposing(e) && matches.length) {
                center(matches[(matches.findIndex(n => n.id === selection) + 1) % matches.length].id);
              }
            }} />
          {query && <span role="status">{matches.length}건</span>}
          <button type="button" className="win98-btn-compact" disabled={!current} onClick={() => current && center(current)}>현재 라벨</button>
          <button type="button" className="win98-btn-compact" title="축소" onClick={() => void zoomOut()}>−</button>
          <span className="w-10 text-center">{Math.round(scale*100)}%</span>
          <button type="button" className="win98-btn-compact" title="확대" onClick={() => void zoomIn()}>+</button>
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

      <div
        className="relative win98-inset flex-1 min-h-0"
        style={{ backgroundColor: "var(--ui-graph-bg)" }}
        onFocusCapture={(e) => {
          const t = e.target instanceof Element ? e.target : null;
          const edgeEl = t?.closest(".react-flow__edge[data-id]");
          if (edgeEl) {
            const id = edgeEl.getAttribute("data-id");
            if (id) setFocusedEdgeId(id);
            return;
          }
          if (t?.closest(".react-flow__node[data-id]")) {
            setFocusedEdgeId(null);
          }
        }}
        onBlurCapture={(e) => {
          const next = e.relatedTarget instanceof Element ? e.relatedTarget : null;
          if (
            !next ||
            (!next.closest('[data-pane-region="graph"]') &&
              !next.closest('[aria-label="선택된 연결 상세"]')) ||
            (!next.closest(".react-flow__edge[data-id]") &&
              !next.closest('[aria-label="선택된 연결 상세"]'))
          ) {
            setFocusedEdgeId(null);
          }
        }}
      >
        <ReactFlow<Node<FlowNodeData>, Edge<FlowEdgeData>>
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={nodeTypes}
          fitView={!initial}
          defaultViewport={initial}
          onMove={(_, v) => setScale(v.zoom)}
          onMoveEnd={(_, v) => viewports.set(project, v)}
          zoomOnDoubleClick={false}
          colorMode={isDark ? "dark" : "light"}
          onPaneClick={() => {
            setSelection(undefined);
            setSelectedEdgeId(null);
            setFocusedEdgeId(null);
            setHoveredEdgeId(null);
          }}
          onNodeClick={(_e, node) => {
            setSelection(node.id);
            setSelectedEdgeId(null);
            setFocusedEdgeId(null);
          }}
          onNodeDoubleClick={(_e, node) => {
            if (!node.data.missing) void openFile(node.data.file, node.data.line);
          }}
          onEdgeClick={(_e, edge) => {
            setSelectedEdgeId(edge.id);
            setSelection(undefined);
          }}
          onEdgeDoubleClick={(_e, edge) => {
            const d = edge.data;
            if (d?.file && d.line) void openFile(d.file, d.line);
          }}
          onEdgeMouseEnter={(_e, edge) => setHoveredEdgeId(edge.id)}
          onEdgeMouseLeave={(_e, edge) => setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))}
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
              label: "분기 메뉴",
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

          <MiniMap
            pannable
            zoomable
            bgColor="var(--ui-surface)"
            maskColor="color-mix(in srgb, var(--ui-text) 8%, transparent)"
            nodeStrokeColor="transparent"
            nodeStrokeWidth={0}
            style={{ width: 150, height: 100, border: "1px solid var(--ui-border-strong)" }}
            nodeColor={(n) => {
              const d = n.data as FlowNodeData | undefined;
              if (d?.missing) return isDark ? "#f87171" : "#c00000";
              if (d?.is_ending) return isDark ? "#94a3b8" : "#64748b";
              if (d?.is_entry) return "var(--ui-accent)";
              return isDark ? "#64748b" : "#6b7280";
            }}
          />
        </ReactFlow>

        {activeEdge?.data && (
          <div
            role="status"
            aria-label="선택된 연결 상세"
            className="absolute bottom-2.5 left-2.5 z-30 ui-hud-pill max-w-[min(380px,calc(100%-185px))] px-2.5 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]"
          >
            <span
              className={`ui-status-pill !py-0 !min-h-[18px] text-[10px] shrink-0 ${
                activeEdge.data.broken ? "is-warn" : "is-info"
              }`}
            >
              {edgeKindBadge(activeEdge.data)}
            </span>
            {activeEdge.data.fullLabel && (
              <span className="font-semibold text-[var(--ui-text)] whitespace-normal break-words" title={activeEdge.data.fullLabel}>
                “{activeEdge.data.fullLabel}”
              </span>
            )}
            <span className="font-mono text-[10px] ui-muted shrink-0">
              {activeEdge.data.sourceName} → {activeEdge.data.targetName}
              {activeEdge.data.line ? ` · L${activeEdge.data.line}` : ""}
            </span>
            {activeEdge.data.file && activeEdge.data.line > 0 && (
              <button
                type="button"
                className="win98-btn-compact !min-h-[20px] !px-2 text-[10px] shrink-0"
                onClick={() => void openFile(activeEdge.data!.file, activeEdge.data!.line)}
              >
                이동
              </button>
            )}
            {selectedEdgeId && (
              <button
                type="button"
                aria-label="연결 고정 해제"
                title="고정 해제 (Esc)"
                className="win98-btn-compact !min-h-[20px] !min-w-[20px] !px-1 text-[10px] shrink-0"
                onClick={() => {
                  setSelectedEdgeId(null);
                  setHoveredEdgeId(null);
                }}
              >
                ×
              </button>
            )}
          </div>
        )}
        {activeNode && (
          <div
            role="status"
            aria-label="선택된 라벨 상세"
            className="absolute bottom-2.5 left-2.5 z-30 ui-hud-pill max-w-[min(360px,calc(100%-185px))] px-2.5 py-1.5 flex items-center gap-2 text-[11px]"
          >
            <SilkIcon name={activeNode.missing ? "exclamation" : activeNode.is_ending ? "flag_red" : "flag_purple"} size={12} />
            <span className="font-mono font-semibold text-[var(--ui-text)] truncate">{activeNode.label_name}</span>
            <span className="font-mono text-[10px] ui-muted shrink-0">
              {activeNode.file}:{activeNode.line}
            </span>
            {!activeNode.missing && (
              <button
                type="button"
                className="win98-btn-compact !min-h-[20px] !px-2 text-[10px] shrink-0"
                onClick={() => void openFile(activeNode.file, activeNode.line)}
              >
                이동
              </button>
            )}
            <button
              type="button"
              aria-label="라벨 선택 해제"
              title="선택 해제 (Esc)"
              className="win98-btn-compact !min-h-[20px] !min-w-[20px] !px-1 text-[10px] shrink-0"
              onClick={() => setSelection(undefined)}
            >
              ×
            </button>
          </div>
        )}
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
