import type { ScriptBlock } from "./types";

export type TimelineFilter = "all" | "visual" | "dialogue";
export type TimelineScope = "label" | "file";
export type TimelineFlagKind =
  | "label"
  | "scene"
  | "show"
  | "hide"
  | "transition"
  | "dialogue"
  | "menu"
  | "audio"
  | "branch";

export interface TimelineFlag {
  id: string;
  line: number;
  endLine: number;
  kind: TimelineFlagKind;
  isVisualTransition: boolean;
  title: string;
  detail: string;
  icon:
    | "flag_purple"
    | "flag_green"
    | "flag_blue"
    | "flag_orange"
    | "flag_red"
    | "flag_pink"
    | "flag_yellow"
    | "comment"
    | "music";
  color: string;
  pct: number;
}

export interface SceneBand {
  spec: string;
  startLine: number;
  endLine: number;
  startPct: number;
  widthPct: number;
  color: string;
}

export interface TimelineData {
  scopeLabel: string;
  rangeStartLine: number;
  rangeEndLine: number;
  flags: TimelineFlag[];
  sceneBands: SceneBand[];
}

const BAND_PALETTE = ["#3b6ea5", "#3a7d5c", "#8a5a44", "#5c4d7d", "#2c6f7e", "#7a4959"];

function colorForBg(spec: string): string {
  const s = spec.trim().toLowerCase();
  if (s === "black") return "#1f1f1f";
  if (s === "white") return "#e5e5e5";
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) | 0;
  return BAND_PALETTE[Math.abs(hash) % BAND_PALETTE.length];
}

function pctOf(line: number, start: number, end: number): number {
  const span = Math.max(1, end - start);
  return Math.max(0, Math.min(100, ((line - start) / span) * 100));
}

export function buildTimelineData(
  blocks: ScriptBlock[],
  cursorLine: number,
  scope: TimelineScope,
  filter: TimelineFilter,
): TimelineData {
  if (blocks.length === 0) {
    return {
      scopeLabel: "비어 있음",
      rangeStartLine: 1,
      rangeEndLine: 1,
      flags: [],
      sceneBands: [],
    };
  }

  let scopedBlocks = blocks;
  let scopeLabel = "파일 전체";

  if (scope === "label") {
    let labelIdx = -1;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].start_line > cursorLine) break;
      if (blocks[i].kind.type === "label") labelIdx = i;
    }
    if (labelIdx >= 0) {
      let endIdx = blocks.length;
      for (let i = labelIdx + 1; i < blocks.length; i++) {
        if (blocks[i].kind.type === "label") {
          endIdx = i;
          break;
        }
      }
      scopedBlocks = blocks.slice(labelIdx, endIdx);
      const lk = blocks[labelIdx].kind;
      scopeLabel = lk.type === "label" ? `label ${lk.name}` : "현재 장면";
    }
  }

  const rangeStartLine = scopedBlocks[0]?.start_line ?? 1;
  const rangeEndLine = Math.max(rangeStartLine + 1, scopedBlocks[scopedBlocks.length - 1]?.end_line ?? rangeStartLine + 1);

  const sceneBands: SceneBand[] = [];
  let activeBg: { spec: string; startLine: number } | null = null;

  // Seed initial background if scoped to a label and earlier scene existed.
  if (scope === "label") {
    for (const b of blocks) {
      if (b.start_line >= rangeStartLine) break;
      if (b.kind.type === "scene") {
        activeBg = { spec: b.kind.image_spec, startLine: rangeStartLine };
      }
    }
  }

  const flags: TimelineFlag[] = [];
  for (const b of scopedBlocks) {
    const k = b.kind;
    if (k.type === "scene") {
      if (activeBg) {
        const sPct = pctOf(activeBg.startLine, rangeStartLine, rangeEndLine);
        const ePct = pctOf(b.start_line, rangeStartLine, rangeEndLine);
        sceneBands.push({
          spec: activeBg.spec,
          startLine: activeBg.startLine,
          endLine: b.start_line,
          startPct: sPct,
          widthPct: Math.max(0.5, ePct - sPct),
          color: colorForBg(activeBg.spec),
        });
      }
      activeBg = { spec: k.image_spec, startLine: b.start_line };
      flags.push({
        id: `scene-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "scene",
        isVisualTransition: true,
        title: "배경 전환",
        detail: `scene ${k.image_spec}${k.transition ? ` with ${k.transition}` : ""}`,
        icon: "flag_green",
        color: "#008000",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "label") {
      flags.push({
        id: `label-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "label",
        isVisualTransition: true,
        title: "라벨 시작",
        detail: `label ${k.name}:`,
        icon: "flag_purple",
        color: "#800080",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "show") {
      flags.push({
        id: `show-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "show",
        isVisualTransition: true,
        title: "캐릭터/표정 전환",
        detail: `show ${k.image_spec}${k.position ? ` at ${k.position}` : ""}`,
        icon: "flag_blue",
        color: "#000080",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "hide") {
      flags.push({
        id: `hide-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "hide",
        isVisualTransition: true,
        title: "캐릭터 퇴장",
        detail: `hide ${k.tag}`,
        icon: "flag_blue",
        color: "#4a6fa5",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "transition") {
      flags.push({
        id: `trans-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "transition",
        isVisualTransition: true,
        title: "화면 전환 효과",
        detail: `with ${k.effect}`,
        icon: "flag_yellow",
        color: "#b07d00",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "menu") {
      flags.push({
        id: `menu-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "menu",
        isVisualTransition: true,
        title: "선택지 분기",
        detail: `menu (${k.choices.length}개 선택지)`,
        icon: "flag_orange",
        color: "#cc5500",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "audio") {
      flags.push({
        id: `audio-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "audio",
        isVisualTransition: false,
        title: k.channel === "music" ? "BGM 전환" : "효과음",
        detail: k.action === "stop" ? `stop ${k.channel}` : `${k.action} ${k.channel} ${k.file ?? ""}`,
        icon: "flag_pink",
        color: "#a02070",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "jump" || k.type === "call") {
      flags.push({
        id: `branch-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "branch",
        isVisualTransition: true,
        title: k.type === "jump" ? "장면 이동 (jump)" : "서브루틴 (call)",
        detail: `${k.type} ${k.target}`,
        icon: "flag_red",
        color: "#a00000",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    } else if (k.type === "dialogue") {
      const clean = k.text.replace(/\{[^}]*\}/g, "").slice(0, 32);
      flags.push({
        id: `dlg-${b.start_line}`,
        line: b.start_line,
        endLine: b.end_line,
        kind: "dialogue",
        isVisualTransition: false,
        title: k.speaker ? `대사 (${k.speaker})` : "나레이션",
        detail: clean,
        icon: "comment",
        color: "#555555",
        pct: pctOf(b.start_line, rangeStartLine, rangeEndLine),
      });
    }
  }

  if (activeBg) {
    const sPct = pctOf(activeBg.startLine, rangeStartLine, rangeEndLine);
    sceneBands.push({
      spec: activeBg.spec,
      startLine: activeBg.startLine,
      endLine: rangeEndLine,
      startPct: sPct,
      widthPct: Math.max(0.5, 100 - sPct),
      color: colorForBg(activeBg.spec),
    });
  }

  const filtered = flags.filter((f) => {
    if (filter === "visual") return f.isVisualTransition;
    if (filter === "dialogue") return f.isVisualTransition || f.kind === "dialogue";
    return true;
  });

  return {
    scopeLabel,
    rangeStartLine,
    rangeEndLine,
    flags: filtered,
    sceneBands,
  };
}
