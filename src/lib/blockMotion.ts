import { expandedBlockRange, moveResultLine } from "./renpyParser";
import type { BlockEditPatch } from "./types";

export type LineRange = [number, number];

export interface MovedLineRange {
  fromStart: number;
  fromEnd: number;
  toStart: number;
  toEnd: number;
}

export interface BlockEditSignal {
  token: number;
  file: string;
  at: number;
  op: BlockEditPatch["op"];
  removed: LineRange | null;
  added: LineRange | null;
  moved: MovedLineRange | null;
}

export interface ArrivalSignal {
  token: number;
  source: "jump" | "edit";
  tone: "default" | "subtle";
  file: string;
  from: number;
  to: number;
  at: number;
}

export interface SidebarArrivalSignal {
  token: number;
  kind: "file" | "image" | "audio" | "folder";
  keys: string[];
  at: number;
}

export function countLines(source: string): number {
  if (source.length === 0) return 0;
  const endsWithNewline = source.endsWith("\n");
  const count = source.split("\n").length;
  return endsWithNewline ? Math.max(0, count - 1) : count;
}

function commonSuffixLines(prev: string, next: string, prevCount: number, nextCount: number): number {
  const a = prev.split(/\r?\n/).slice(0, prevCount);
  const b = next.split(/\r?\n/).slice(0, nextCount);
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
}

export function computeBlockEditRange(
  prevContent: string,
  nextContent: string,
  patch: BlockEditPatch,
): {
  removed: LineRange | null;
  added: LineRange | null;
  moved: MovedLineRange | null;
  arrivalRange: LineRange | null;
} {
  const prevLines = countLines(prevContent);
  const nextLines = countLines(nextContent);

  if (patch.op === "insert_after" || patch.op === "insert_kind_after") {
    const delta = nextLines - prevLines;
    // 여러 줄 문장 안쪽이 지정되면 실제로는 그 문장 뒤에 들어간다.
    const pos = Math.max(
      Math.min(Math.max(0, patch.after_line), prevLines),
      prevLines - commonSuffixLines(prevContent, nextContent, prevLines, nextLines),
    );
    const added: LineRange | null = delta > 0 ? [pos + 1, pos + delta] : null;
    return { removed: null, added, moved: null, arrivalRange: added };
  }

  if (patch.op === "delete") {
    const removed = expandedBlockRange(prevContent, patch.start_line, patch.end_line);
    // 본문이 비면 그 자리에 pass 줄이 들어간다.
    const filler = nextLines - (prevLines - (removed[1] - removed[0] + 1));
    return {
      removed,
      added: filler > 0 ? [removed[0], removed[0] + filler - 1] : null,
      moved: null,
      arrivalRange: null,
    };
  }

  if (patch.op === "replace" || patch.op === "replace_kind") {
    const oldLen = Math.max(0, patch.end_line - patch.start_line + 1);
    const newLen = oldLen + (nextLines - prevLines);
    const removed: LineRange = [patch.start_line, patch.end_line];
    const added: LineRange | null =
      newLen > 0 ? [patch.start_line, patch.start_line + newLen - 1] : null;
    return { removed, added, moved: null, arrivalRange: added };
  }

  // move
  const [fromStart, fromEnd] = expandedBlockRange(prevContent, patch.src_start, patch.src_end);
  const len = fromEnd - fromStart + 1;
  const toStart = moveResultLine(prevContent, patch.src_start, patch.src_end, patch.target_after_line);
  const toEnd = toStart + len - 1;
  if (toStart === fromStart) {
    return { removed: null, added: null, moved: null, arrivalRange: null };
  }
  const moved: MovedLineRange = { fromStart, fromEnd, toStart, toEnd };
  // 떠난 자리의 본문이 비면 pass 줄이 남는다.
  const filler = nextLines - prevLines;
  const fillerStart = toStart > fromStart ? fromStart : fromStart + len;
  const added: LineRange | null = filler > 0 ? [fillerStart, fillerStart + filler - 1] : null;
  return { removed: null, added, moved, arrivalRange: [toStart, toEnd] };
}

export function mapLineAfterToBefore(
  newLine: number,
  edit: Pick<BlockEditSignal, "op" | "removed" | "added" | "moved">,
): number | null {
  if (edit.op === "insert_after" || edit.op === "insert_kind_after") {
    if (!edit.added) return newLine;
    const [a0, a1] = edit.added;
    if (newLine < a0) return newLine;
    if (newLine <= a1) return null;
    return newLine - (a1 - a0 + 1);
  }

  if (edit.op === "delete" || edit.op === "replace" || edit.op === "replace_kind") {
    if (!edit.removed) return newLine;
    const [r0, r1] = edit.removed;
    if (newLine < r0) return newLine;
    const addedLen = edit.added ? edit.added[1] - edit.added[0] + 1 : 0;
    const removedLen = r1 - r0 + 1;
    if (edit.added && newLine <= edit.added[1]) return null;
    return newLine - (addedLen - removedLen);
  }

  if (!edit.moved) return newLine;
  const { fromStart, fromEnd, toStart, toEnd } = edit.moved;
  const len = fromEnd - fromStart + 1;
  if (newLine >= toStart && newLine <= toEnd) {
    return fromStart + (newLine - toStart);
  }
  const filler = edit.added ? edit.added[1] - edit.added[0] + 1 : 0;
  // 옮긴 블록을 뺀 나머지 줄에서의 위치 → 원래 줄
  const rest = newLine < toStart ? newLine : newLine - len;
  if (rest < fromStart) return rest;
  return rest < fromStart + filler ? null : rest - filler + len;
}
