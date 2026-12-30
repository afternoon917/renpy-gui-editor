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

export function computeMoveFocusLine(
  srcStart: number,
  srcEnd: number,
  targetAfterLine: number,
  totalLines: number,
): number {
  if (targetAfterLine >= srcStart && targetAfterLine < srcEnd) {
    return srcStart;
  }
  const len = Math.max(0, srcEnd - srcStart + 1);
  const remaining = Math.max(0, totalLines - len);
  const rawInsertPos = targetAfterLine >= srcEnd ? targetAfterLine - len : targetAfterLine;
  const insertPos = Math.min(Math.max(0, rawInsertPos), remaining);
  return insertPos + 1;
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
    const pos = Math.min(Math.max(0, patch.after_line), prevLines);
    const added: LineRange | null = delta > 0 ? [pos + 1, pos + delta] : null;
    return { removed: null, added, moved: null, arrivalRange: added };
  }

  if (patch.op === "delete") {
    return {
      removed: [patch.start_line, patch.end_line],
      added: null,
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
  if (patch.target_after_line >= patch.src_start && patch.target_after_line < patch.src_end) {
    return { removed: null, added: null, moved: null, arrivalRange: null };
  }
  const len = patch.src_end - patch.src_start + 1;
  const toStart = computeMoveFocusLine(patch.src_start, patch.src_end, patch.target_after_line, prevLines);
  const toEnd = toStart + len - 1;
  if (toStart === patch.src_start && toEnd === patch.src_end) {
    return { removed: null, added: null, moved: null, arrivalRange: null };
  }
  const moved: MovedLineRange = {
    fromStart: patch.src_start,
    fromEnd: patch.src_end,
    toStart,
    toEnd,
  };
  return { removed: null, added: null, moved, arrivalRange: [toStart, toEnd] };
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

  if (edit.op === "delete") {
    if (!edit.removed) return newLine;
    const [r0, r1] = edit.removed;
    if (newLine < r0) return newLine;
    return newLine + (r1 - r0 + 1);
  }

  if (edit.op === "replace" || edit.op === "replace_kind") {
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
  if (toStart > fromStart) {
    if (newLine >= fromStart && newLine < toStart) return newLine + len;
    return newLine;
  }
  if (newLine > toEnd && newLine <= fromEnd) return newLine - len;
  return newLine;
}
