import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "@dagrejs/dagre";
import { AlertTriangle, RefreshCw } from "lucide-react";
import type { FlowNode } from "../lib/types";
import { useEditorStore } from "../store/editorStore";

type FlowNodeData = FlowNode & Record<string, unknown>;

function LabelNode({ data }: NodeProps<Node<FlowNodeData>>) {
  return (
    <div
      className={`w-[220px] rounded-xl border px-3 py-2.5 shadow-lg transition cursor-pointer ${
        data.missing
          ? "bg-rose-950/90 border-rose-500/80 text-rose-100"
          : data.is_entry
            ? "bg-indigo-950/90 border-indigo-400 text-white"
            : "bg-studio-surface border-studio-border text-slate-100 hover:border-cyan-400/70"
      }`}
    >
      <Handle type="target" position={Position.Top} className="!bg-cyan-400 !w-2 !h-2" />
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="font-mono text-xs font-bold truncate">{data.label_name}</span>
        {data.is_entry && (
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/40 text-indigo-100">START</span>
        )}
        {data.missing && (
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/40 text-rose-100">MISSING</span>
        )}
      </div>
      <div className="text-[10px] text-studio-muted truncate">
        {data.file} · L{data.line} · 대사 {data.dialogue_count}줄
      </div>
      {data.preview_text && (
        <div className="mt-1.5 text-[11px] text-slate-300 line-clamp-2 leading-snug">
          {data.preview_text}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} className="!bg-emerald-400 !w-2 !h-2" />
    </div>
  );
}

const nodeTypes = { labelNode: LabelNode };

export function FlowGraphView() {
  const { graph, openFile, refreshGraph } = useEditorStore();

  const { nodes, edges } = useMemo(() => {
    if (!graph) return { nodes: [] as Node<FlowNodeData>[], edges: [] as Edge[] };

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: "TB", nodesep: 130, ranksep: 135 });

    graph.nodes.forEach((n) => g.setNode(n.id, { width: 220, height: 96 }));
    graph.edges.forEach((e) => g.setEdge(e.source, e.target));
    dagre.layout(g);

    const rfNodes: Node<FlowNodeData>[] = graph.nodes.map((n) => {
      const pos = g.node(n.id);
      return {
        id: n.id,
        type: "labelNode",
        position: { x: (pos?.x ?? 0) - 110, y: (pos?.y ?? 0) - 48 },
        data: n as FlowNodeData,
      };
    });

    const compactLabel = (raw: string | null, kind: string): string | undefined => {
      const text = raw ?? (kind === "call" ? "call" : "");
      if (!text) return undefined;
      return text.length > 14 ? `${text.slice(0, 13)}…` : text;
    };

    const rfEdges: Edge[] = graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: compactLabel(e.label, e.kind),
      labelShowBg: true,
      labelBgPadding: [6, 3],
      labelBgBorderRadius: 4,
      animated: e.kind === "menu",
      style: {
        stroke: e.broken ? "#f43f5e" : e.kind === "call" ? "#22d3ee" : e.kind === "menu" ? "#fbbf24" : "#818cf8",
        strokeWidth: 2,
        strokeDasharray: e.kind === "call" ? "5 4" : undefined,
      },
      labelStyle: { fill: "#fde68a", fontSize: 10, fontWeight: 600 },
      labelBgStyle: { fill: "#0f172a", fillOpacity: 0.94, stroke: "#334155", strokeWidth: 0.5 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: e.broken ? "#f43f5e" : e.kind === "call" ? "#22d3ee" : e.kind === "menu" ? "#fbbf24" : "#818cf8",
      },
    }));

    return { nodes: rfNodes, edges: rfEdges };
  }, [graph]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#090d14] relative">
      <div className="px-4 py-2 border-b border-studio-border bg-studio-panel flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-4 text-xs">
          <span className="font-semibold text-white">전체 프로젝트 분기 플로우차트</span>
          <span className="text-studio-muted">
            노드 {graph?.nodes.length ?? 0}개 · 연결 {graph?.edges.length ?? 0}개
          </span>
          <div className="hidden md:flex items-center gap-3 text-[11px] text-studio-muted">
            <span className="flex items-center gap-1"><i className="w-3 h-0.5 bg-indigo-400 inline-block" /> jump</span>
            <span className="flex items-center gap-1"><i className="w-3 h-0.5 border-t-2 border-dashed border-cyan-400 inline-block" /> call</span>
            <span className="flex items-center gap-1"><i className="w-3 h-0.5 bg-amber-400 inline-block" /> menu</span>
            <span className="flex items-center gap-1"><i className="w-3 h-0.5 bg-rose-500 inline-block" /> 깨진 점프</span>
          </div>
        </div>
        <button
          onClick={() => void refreshGraph()}
          className="px-2.5 py-1 rounded-md text-xs bg-studio-elevated hover:bg-slate-600 text-slate-200 flex items-center gap-1.5 transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          새로고침
        </button>
      </div>

      {graph && graph.warnings.length > 0 && (
        <div className="px-4 py-2 bg-rose-950/50 border-b border-rose-500/40 text-xs text-rose-200 flex items-center gap-2 shrink-0 overflow-x-auto">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>경고 {graph.warnings.length}건:</span>
          {graph.warnings.map((w, i) => (
            <button
              key={i}
              onClick={() => void openFile(w.file, w.line)}
              className="px-2 py-0.5 rounded bg-rose-900/50 hover:bg-rose-800/70 text-[11px] whitespace-nowrap transition"
            >
              {w.message} ({w.file}:L{w.line})
            </button>
          ))}
        </div>
      )}

      <div className="flex-1 min-h-0">
        <ReactFlow<Node<FlowNodeData>, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          colorMode="dark"
          onNodeClick={(_e, node) => {
            if (!node.data.missing) {
              void openFile(node.data.file, node.data.line);
            }
          }}
        >
          <Background color="#1e293b" gap={24} />
          <Controls />
          <MiniMap nodeColor={(n) => {
            const d = n.data as FlowNodeData | undefined;
            return d?.missing ? "#f43f5e" : d?.is_entry ? "#6366f1" : "#334155";
          }} />
        </ReactFlow>
      </div>
    </div>
  );
}
