import type { DockNode } from "./dockLayout";

export interface BuiltinLayoutPreset {
  id: string;
  name: string;
  shortName: string;
  description: string;
  summary: string;
  build: () => DockNode;
}

export interface CustomLayoutPreset {
  id: string;
  name: string;
  tree: DockNode;
  uiScale: number;
  createdAt: number;
}

export const BUILTIN_PRESETS: BuiltinLayoutPreset[] = [
  {
    id: "studio",
    name: "기본 스튜디오",
    shortName: "스튜디오",
    description: "탐색기 · 미리보기/타임라인 · 블록|코드 · 속성 균형 배치",
    summary: "탐색기 | 미리보기·타임라인·블록|코드 | 속성",
    build: () => ({
      type: "split",
      id: "studio-root",
      direction: "row",
      sizes: [18, 63, 19],
      children: [
        { type: "leaf", id: "studio-sidebar", pane: "sidebar" },
        {
          type: "split",
          id: "studio-center",
          direction: "column",
          sizes: [30, 12, 58],
          children: [
            { type: "leaf", id: "studio-preview", pane: "preview" },
            { type: "leaf", id: "studio-timeline", pane: "timeline" },
            {
              type: "split",
              id: "studio-editor",
              direction: "row",
              sizes: [43, 57],
              children: [
                { type: "leaf", id: "studio-blocks", pane: "blocks" },
                { type: "leaf", id: "studio-code", pane: "code" },
              ],
            },
          ],
        },
        { type: "leaf", id: "studio-inspector", pane: "inspector" },
      ],
    }),
  },
  {
    id: "writer",
    name: "시나리오 작가",
    shortName: "작가",
    description: "코드 창을 숨기고 블록 목록과 속성을 넓게 배치",
    summary: "탐색기 | 미리보기·타임라인·블록 | 넓은 속성",
    build: () => ({
      type: "split",
      id: "writer-root",
      direction: "row",
      sizes: [17, 58, 25],
      children: [
        { type: "leaf", id: "writer-sidebar", pane: "sidebar" },
        {
          type: "split",
          id: "writer-center",
          direction: "column",
          sizes: [29, 12, 59],
          children: [
            { type: "leaf", id: "writer-preview", pane: "preview" },
            { type: "leaf", id: "writer-timeline", pane: "timeline" },
            { type: "leaf", id: "writer-blocks", pane: "blocks" },
          ],
        },
        { type: "leaf", id: "writer-inspector", pane: "inspector" },
      ],
    }),
  },
  {
    id: "coder",
    name: "코드 집중 IDE",
    shortName: "코드 IDE",
    description: "코드 편집기를 중앙 전면에 두고 오른쪽에 미리보기·타임라인·속성을 세로로 배치",
    summary: "탐색기 | 넓은 코드 | 미리보기·타임라인·속성",
    build: () => ({
      type: "split",
      id: "coder-root",
      direction: "row",
      sizes: [17, 53, 30],
      children: [
        { type: "leaf", id: "coder-sidebar", pane: "sidebar" },
        { type: "leaf", id: "coder-code", pane: "code" },
        {
          type: "split",
          id: "coder-right",
          direction: "column",
          sizes: [30, 14, 56],
          children: [
            { type: "leaf", id: "coder-preview", pane: "preview" },
            { type: "leaf", id: "coder-timeline", pane: "timeline" },
            { type: "leaf", id: "coder-inspector", pane: "inspector" },
          ],
        },
      ],
    }),
  },
  {
    id: "director",
    name: "연출·스테이지 중심",
    shortName: "연출",
    description: "16:9 장면 미리보기와 타임라인을 상단 전폭으로 크게 띄우는 연출 전용 배치",
    summary: "상단 대형 미리보기·타임라인 / 하단 탐색기|블록|속성",
    build: () => ({
      type: "split",
      id: "director-root",
      direction: "column",
      sizes: [54, 46],
      children: [
        {
          type: "split",
          id: "director-stage",
          direction: "column",
          sizes: [78, 22],
          children: [
            { type: "leaf", id: "director-preview", pane: "preview" },
            { type: "leaf", id: "director-timeline", pane: "timeline" },
          ],
        },
        {
          type: "split",
          id: "director-bottom",
          direction: "row",
          sizes: [22, 48, 30],
          children: [
            { type: "leaf", id: "director-sidebar", pane: "sidebar" },
            { type: "leaf", id: "director-blocks", pane: "blocks" },
            { type: "leaf", id: "director-inspector", pane: "inspector" },
          ],
        },
      ],
    }),
  },
  {
    id: "compact",
    name: "컴팩트 / 태블릿",
    shortName: "컴팩트",
    description: "좁은 화면 및 16:10 태블릿 — 블록·코드 탭 전환 + 넓은 미리보기·속성",
    summary: "탐색기 | 미리보기·타임라인·탭[블록, 코드] | 속성",
    build: () => ({
      type: "split",
      id: "tablet-root",
      direction: "row",
      sizes: [21, 53, 26],
      children: [
        { type: "leaf", id: "tablet-sidebar", pane: "sidebar" },
        {
          type: "split",
          id: "tablet-center",
          direction: "column",
          sizes: [35, 14, 51],
          children: [
            { type: "leaf", id: "tablet-preview", pane: "preview" },
            { type: "leaf", id: "tablet-timeline", pane: "timeline" },
            {
              type: "tabs",
              id: "tablet-tabs",
              panes: ["blocks", "code"],
              activePane: "blocks",
            },
          ],
        },
        { type: "leaf", id: "tablet-inspector", pane: "inspector" },
      ],
    }),
  },
];

export function getBuiltinPreset(id: string): BuiltinLayoutPreset | undefined {
  const normalized = id === "tablet-16x10" ? "compact" : id;
  return BUILTIN_PRESETS.find((p) => p.id === normalized);
}

export function buildDefaultDockTree(): DockNode {
  return BUILTIN_PRESETS[0].build();
}

export interface AssetLayoutPreset {
  id: string;
  name: string;
  description: string;
  build: () => DockNode<import("./dockLayout").AssetDockPaneId>;
}

export const ASSET_BUILTIN_PRESETS: AssetLayoutPreset[] = [
  {
    id: "asset-studio",
    name: "기본 3단",
    description: "에셋 목록 · 작업대 · 속성을 3단으로 배치 (데스크톱 기본)",
    build: () => ({
      type: "split",
      id: "asset-studio-root",
      direction: "row",
      sizes: [20, 54, 26],
      children: [
        { type: "leaf", id: "asset-studio-list", pane: "asset_list" },
        { type: "leaf", id: "asset-studio-stage", pane: "asset_stage" },
        { type: "leaf", id: "asset-studio-inspector", pane: "asset_inspector" },
      ],
    }),
  },
  {
    id: "asset-tablet",
    name: "태블릿 2단",
    description: "작업대 + 속성 중심 2단 배치, 목록은 필요할 때 열기 (태블릿 기본)",
    build: () => ({
      type: "split",
      id: "asset-tablet-root",
      direction: "row",
      sizes: [66, 34],
      children: [
        { type: "leaf", id: "asset-tablet-stage", pane: "asset_stage" },
        { type: "leaf", id: "asset-tablet-inspector", pane: "asset_inspector" },
      ],
    }),
  },
  {
    id: "asset-code",
    name: "GUI + 코드",
    description: "작업대 · 속성 · GUI 코드를 나란히 배치",
    build: () => ({
      type: "split",
      id: "asset-code-root",
      direction: "row",
      sizes: [46, 26, 28],
      children: [
        { type: "leaf", id: "asset-code-stage", pane: "asset_stage" },
        { type: "leaf", id: "asset-code-inspector", pane: "asset_inspector" },
        { type: "leaf", id: "asset-code-code", pane: "asset_code" },
      ],
    }),
  },
  {
    id: "asset-focus",
    name: "작업대 집중",
    description: "넓은 작업대 + 우측 속성/목록/코드 탭 묶음",
    build: () => ({
      type: "split",
      id: "asset-focus-root",
      direction: "row",
      sizes: [72, 28],
      children: [
        { type: "leaf", id: "asset-focus-stage", pane: "asset_stage" },
        {
          type: "tabs",
          id: "asset-focus-tabs",
          panes: ["asset_inspector", "asset_list", "asset_code"],
          activePane: "asset_inspector",
        },
      ],
    }),
  },
];

export function getBuiltinAssetPreset(id: string): AssetLayoutPreset | undefined {
  return ASSET_BUILTIN_PRESETS.find((p) => p.id === id);
}

export function buildDefaultAssetDockTree(
  isTablet = false,
): DockNode<import("./dockLayout").AssetDockPaneId> {
  const preset = getBuiltinAssetPreset(isTablet ? "asset-tablet" : "asset-studio")!;
  return preset.build();
}
