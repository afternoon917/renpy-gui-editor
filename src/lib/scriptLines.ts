import type { FlowGraph, ScriptBlock } from "./types";

/**
 * Line of the block whose text the scene preview shows in the dialogue box at `cursorLine`.
 * Mirrors evaluateSceneState: the text survives show/hide/audio and is cleared by scene.
 */
export function shownDialogueLine(blocks: ScriptBlock[], cursorLine: number): number | null {
  let line: number | null = null;
  for (const b of blocks) {
    if (b.start_line > cursorLine) break;
    const k = b.kind;
    if (k.type === "label" || k.type === "scene") line = null;
    else if (k.type === "dialogue") line = b.start_line;
    else if (k.type === "menu" && k.caption && cursorLine <= b.end_line) line = b.start_line;
  }
  return line;
}

function nearest(lines: number[], to: number): number | null {
  return lines.reduce<number | null>(
    (best, l) => (best === null || Math.abs(l - to) < Math.abs(best - to) ? l : best),
    null,
  );
}

/** Current line of `label name` in the edited buffer; `diskLine` when it no longer exists. */
export function resolveLabelLine(blocks: ScriptBlock[], name: string, diskLine: number): number {
  const lines = blocks.flatMap((b) => (b.kind.type === "label" && b.kind.name === name ? [b.start_line] : []));
  return nearest(lines, diskLine) ?? diskLine;
}

/** Same first-token rule the flow graph uses for jump/call targets. */
function targetName(raw: string | null | undefined): string {
  return (raw ?? "").trim().split(/\s+/)[0].split("(")[0];
}

/**
 * Map a graph line (indexed from the saved file) onto the edited buffer: find the label that
 * owned it, then the statement leading to `target` ("END" = return) nearest the shifted line.
 */
export function resolveGraphLine(
  graph: FlowGraph,
  blocks: ScriptBlock[],
  file: string,
  diskLine: number,
  target?: string,
): number {
  const owner = graph.nodes
    .filter((n) => n.file === file && !n.missing && !n.is_ending && n.line <= diskLine)
    .sort((a, b) => b.line - a.line)[0];
  if (!owner) return diskLine;
  const start = resolveLabelLine(blocks, owner.label_name, owner.line);
  const shifted = diskLine + start - owner.line;
  if (diskLine === owner.line || target === undefined) return shifted;
  const end = blocks.find((b) => b.kind.type === "label" && b.start_line > start)?.start_line ?? Infinity;
  const hits: number[] = [];
  for (const b of blocks) {
    if (b.start_line < start || b.start_line >= end) continue;
    const k = b.kind;
    if (k.type === "return" && target === "END") hits.push(b.start_line);
    else if ((k.type === "jump" || k.type === "call") && targetName(k.target) === target) hits.push(b.start_line);
    else if (k.type === "menu") {
      for (const c of k.choices) {
        if (targetName(c.jump_target) === target || targetName(c.call_target) === target) hits.push(c.start_line);
      }
    }
  }
  return nearest(hits, shifted) ?? shifted;
}
