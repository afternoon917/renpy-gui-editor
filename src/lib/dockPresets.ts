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
    description: "탐색기 · 프리뷰/타임라인 · 블록|코드 · 인스펙터 균형 배치",
    summary: "탐색기 | 프리뷰·타임라인·블록|코드 | 인스펙터",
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
    description: "코드 창을 숨기고 블록 리스트와 속성 인스펙터를 넓게 배치",
    summary: "탐색기 | 프리뷰·타임라인·블록 | 넓은 인스펙터",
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
    description: "코드 에디터를 중앙 전면에 두고 프리뷰·타임라인·인스펙터를 우측 스택으로 배치",
    summary: "탐색기 | 넓은 코드 | 프리뷰·타임라인·인스펙터",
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
    description: "16:9 장면 프리뷰와 타임라인을 상단 전폭으로 크게 띄우는 연출 전용 배치",
    summary: "상단 대형 프리뷰·타임라인 / 하단 탐색기|블록|인스펙터",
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
    name: "노트북·탭 컴팩트",
    shortName: "컴팩트",
    description: "작은 화면을 위해 블록과 코드를 탭으로 묶어 가로 공간을 확보",
    summary: "탐색기 | 프리뷰·타임라인·탭[블록, 코드] | 인스펙터",
    build: () => ({
      type: "split",
      id: "compact-root",
      direction: "row",
      sizes: [20, 56, 24],
      children: [
        { type: "leaf", id: "compact-sidebar", pane: "sidebar" },
        {
          type: "split",
          id: "compact-center",
          direction: "column",
          sizes: [32, 13, 55],
          children: [
            { type: "leaf", id: "compact-preview", pane: "preview" },
            { type: "leaf", id: "compact-timeline", pane: "timeline" },
            {
              type: "tabs",
              id: "compact-tabs",
              panes: ["blocks", "code"],
              activePane: "blocks",
            },
          ],
        },
        { type: "leaf", id: "compact-inspector", pane: "inspector" },
      ],
    }),
  },
  {
    id: "tablet-16x10",
    name: "태블릿 16:10",
    shortName: "태블릿",
    description: "16:10 안드로이드 태블릿 가로 화면 최적화 — 블록/코드 탭 전환 + 넓은 프리뷰·인스펙터",
    summary: "탐색기(21%) | 프리뷰·타임라인·탭[블록,코드](53%) | 인스펙터(26%)",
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
  return BUILTIN_PRESETS.find((p) => p.id === id);
}

export function buildDefaultDockTree(): DockNode {
  return BUILTIN_PRESETS[0].build();
}
