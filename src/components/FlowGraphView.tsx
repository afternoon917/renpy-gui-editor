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
import type { FlowNode } from "../lib/types";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";

type FlowNodeData = FlowNode & Record<string, unknown>;

function LabelNode({ data }: NodeProps<Node<FlowNodeData>>) {
  return (
    <div className="window w-[220px] cursor-pointer shadow-md">
      <Handle type="target" position={Position.Top} className="!bg-[#000080] !w-2 !h-2 !border-white" />
      <div
        className={`title-bar !py-[2px] !px-[5px] ${
          data.missing ? "!bg-gradient-to-r !from-[#800000] !to-[#c00000]" : data.is_entry ? "" : "inactive"
        }`}
      >
        <div className="title-bar-text flex items-center gap-1 text-[11px] truncate">
          <SilkIcon name={data.missing ? "exclamation" : data.is_entry ? "flag_green" : "flag_purple"} size={12} />
          <span className="truncate font-mono">{data.label_name}</span>
        </div>
      </div>
      <div className="window-body !m-0 p-2 bg-[#ececec] text-black space-y-1">
        <div className="text-[10px] text-[#444] font-mono">
          {data.file} · L{data.line} · 대사 {data.dialogue_count}줄
        </div>
        {data.preview_text && (
          <div className="text-[10px] leading-snug bg-white win98-inset p-1 line-clamp-2">
            {data.preview_text}
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-[#008000] !w-2 !h-2 !border-white" />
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

    const rfEdges: Edge[] = graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: compactLabel(e.label, e.kind),
      labelShowBg: true,
      labelBgPadding: [6, 3],
      labelBgBorderRadius: 0,
      animated: e.kind === "menu",
      style: {
        stroke: e.broken ? "#c00000" : e.kind === "call" ? "#008080" : e.kind === "menu" ? "#b05000" : "#000080",
        strokeWidth: 2,
        strokeDasharray: e.kind === "call" ? "5 4" : undefined,
      },
      labelStyle: { fill: "#000000", fontSize: 10, fontWeight: 700 },
      labelBgStyle: { fill: "#ffffe1", fillOpacity: 1, stroke: "#000000", strokeWidth: 1 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: e.broken ? "#c00000" : e.kind === "call" ? "#008080" : e.kind === "menu" ? "#b05000" : "#000080",
      },
    }));

    return { nodes: rfNodes, edges: rfEdges };
  }, [graph]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#c0c0c0] p-1 gap-1">
      <div className="win98-raised px-2 py-1 flex items-center justify-between gap-2 shrink-0 text-[11px]">
        <div className="flex items-center gap-3">
          <span className="font-bold text-[#000080] inline-flex items-center gap-1">
            <SilkIcon name="chart_organisation" size={14} />
            전체 프로젝트 분기 플로우차트
          </span>
          <span>노드 {graph?.nodes.length ?? 0}개 · 연결 {graph?.edges.length ?? 0}개</span>
          <span className="hidden md:inline-flex items-center gap-2 text-[10px]">
            <span><i className="w-3 h-0.5 bg-[#000080] inline-block align-middle mr-0.5" />jump</span>
            <span><i className="w-3 h-0.5 border-t-2 border-dashed border-[#008080] inline-block align-middle mr-0.5" />call</span>
            <span><i className="w-3 h-0.5 bg-[#b05000] inline-block align-middle mr-0.5" />menu</span>
            <span><i className="w-3 h-0.5 bg-[#c00000] inline-block align-middle mr-0.5" />깨진 점프</span>
          </span>
        </div>
        <button type="button" className="win98-btn-compact" onClick={() => void refreshGraph()}>
          <SilkIcon name="arrow_refresh" size={12} /> 새로고침
        </button>
      </div>

      {graph && graph.warnings.length > 0 && (
        <div className="px-2 py-1 bg-[#ffffe1] border border-[#c00000] text-[11px] flex items-center gap-1.5 shrink-0 overflow-x-auto">
          <SilkIcon name="error" size={14} />
          <b className="text-[#c00000]">경고 {graph.warnings.length}건:</b>
          {graph.warnings.map((w, i) => (
            <button key={i} type="button" className="win98-btn-compact !min-h-[19px] text-[10px]" onClick={() => void openFile(w.file, w.line)}>
              {w.message} ({w.file}:L{w.line})
            </button>
          ))}
        </div>
      )}

      <div className="win98-inset flex-1 min-h-0 bg-[#008080]/15">
        <ReactFlow<Node<FlowNodeData>, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          colorMode="light"
          onNodeClick={(_e, node) => {
            if (!node.data.missing) void openFile(node.data.file, node.data.line);
          }}
        >
          <Background color="#9aa0a6" gap={20} />
          <Controls />
          <MiniMap
            pannable
            zoomable
            bgColor="#efefef"
            maskColor="rgba(0, 0, 128, 0.12)"
            nodeStrokeColor="#000000"
            nodeStrokeWidth={2}
            style={{ width: 150, height: 100, backgroundColor: "#efefef", border: "2px inset #808080" }}
            nodeColor={(n) => {
              const d = n.data as FlowNodeData | undefined;
              return d?.missing ? "#c00000" : d?.is_entry ? "#000080" : "#6b7280";
            }}
          />
        </ReactFlow>
      </div>
    </div>
  );
}
