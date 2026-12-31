import { collectLabelNames, computeInsertPosition, uniqueLabelName, type InsertPosition } from "./insertPosition";
import {
  applyEditPatch,
  expandedBlockRange,
  formatBlock,
  isElseBranch,
  parseScript,
  scanStatements,
  splitLinesPreserve,
  statementBlockEnd,
} from "./renpyParser";
import type { BlockKind, ScriptBlock } from "./types";

export const NO_STORY_POSITION = "이 위치에는 장면 이벤트를 넣을 수 없습니다. 라벨 안쪽 줄을 선택하세요.";

/** 선택한 블록(없으면 커서 줄) 아래에 장면 이벤트를 넣을 위치. null이면 넣을 수 없다. */
export function blockInsertPosition(
  source: string,
  block: ScriptBlock | undefined,
  cursorLine: number,
): InsertPosition | null {
  if (!block) return computeInsertPosition(source, cursorLine);
  // 메뉴의 마지막 줄은 선택지 본문이므로 헤더를 기준으로 메뉴 전체 뒤를 찾는다.
  const pos = computeInsertPosition(source, block.kind.type === "menu" ? block.start_line : block.end_line);
  return pos && { afterLine: pos.afterLine, indent: pos.indent };
}

/**
 * 블록 복제에 쓸 줄과 위치. 라벨은 본문(과 딸린 로컬 라벨)까지 복제하고,
 * 라벨·메뉴 이름은 겹치지 않게 바꾼다. call의 from 절도 라벨을 만들므로 뗀다(빌드할 때 다시 붙는다). 짝이 필요한 elif/else는 null.
 */
export function planDuplicate(
  source: string,
  block: ScriptBlock,
  labelNames: Iterable<string>,
): { afterLine: number; text: string; focusLine: number } | null {
  const { lines } = splitLinesPreserve(source.replace(/^\uFEFF/, ""));
  const stmts = scanStatements(lines);
  const idx = stmts.findIndex((s) => s.start === block.start_line - 1);
  if (isElseBranch(stmts[idx])) return null;

  const isLabel = block.kind.type === "label" && idx >= 0;
  const root = block.kind.type === "label" ? block.kind.name : "";
  let end = expandedBlockRange(source, block.start_line, block.end_line)[1];
  if (isLabel) {
    end = statementBlockEnd(stmts, idx) + 1;
    while (!root.includes(".")) {
      const nextIdx = stmts.findIndex((s) => s.start >= end);
      const next = stmts[nextIdx];
      const name = next?.kind === "label" ? (next.code.match(/^label\s+([^\s:(]+)/)?.[1] ?? "") : "";
      if (!name.startsWith(".") && !name.startsWith(`${root}.`)) break;
      end = statementBlockEnd(stmts, nextIdx) + 1;
    }
  }

  const copy = lines.slice(block.start_line - 1, end);
  const names = new Set([...labelNames, ...collectLabelNames({ "": source })]);
  let newRoot = "";
  for (const s of stmts) {
    if (s.start < block.start_line - 1 || s.start >= end || s.inOther) continue;
    const from = /^call\s/.test(s.code) ? s.code.match(/\sfrom\s+([\p{L}\p{N}\p{M}_.]+)$/u)?.[1] : undefined;
    if (from) {
      const last = s.end - (block.start_line - 1);
      copy[last] = copy[last].replace(new RegExp(`\\s+from\\s+${from.replace(/\./g, "\\.")}(\\s*(?:#.*)?)$`), "$1");
      continue;
    }
    if (s.kind !== "label" && s.kind !== "menu") continue;
    const at = s.start - (block.start_line - 1);
    copy[at] = copy[at].replace(/^(\s*(?:label|menu)\s+)([^\s:(]+)/, (_m, head: string, name: string) => {
      // 새 전역 라벨 아래로 함께 옮겨지는 로컬 라벨은 이름이 겹치지 않는다.
      if (newRoot && name.startsWith(".")) return head + name;
      const unique =
        newRoot && name.startsWith(`${root}.`) ? newRoot + name.slice(root.length) : uniqueLabelName(name, names);
      names.add(unique);
      if (isLabel && at === 0 && !name.includes(".")) newRoot = unique;
      return head + unique;
    });
  }
  const gap = isLabel ? 1 : 0;
  return { afterLine: end, text: (gap ? "\n" : "") + copy.join("\n"), focusLine: end + 1 + gap };
}

/** 삭제한 뒤 같은 순서에 오는 블록의 줄. 연속으로 지울 때 선택이 비지 않게 한다. */
export function focusLineAfterDelete(source: string, startLine: number, endLine: number, blockIdx: number): number {
  try {
    const next = parseScript(applyEditPatch(source, { op: "delete", start_line: startLine, end_line: endLine }));
    return next[Math.min(blockIdx, next.length - 1)]?.start_line ?? 1;
  } catch {
    // 삭제할 수 없는 블록: 이유는 applyEdit가 알린다.
    return startLine;
  }
}

/** 라벨·점프 이름 등이 스크립트에 쓸 수 없는 값이면 그 이유. */
export function blockKindError(kind: BlockKind): string | null {
  try {
    formatBlock(kind, 0);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
