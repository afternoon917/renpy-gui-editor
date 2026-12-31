import {
  isElseBranch,
  leadingSpaces,
  scanStatements,
  splitLinesPreserve,
  statementBlockEnd,
  type StatementLine,
} from "./renpyParser";

export interface InsertPosition {
  /** 1-based line to insert after. */
  afterLine: number;
  indent: number;
  /** Korean explanation when the statement could not go right at the cursor line. */
  note?: string;
}

const DECLARATION = /^(define|default|image|init|screen|transform|style|layeredimage|translate|testcase|rpy|python)\b/;

/** Whether a statement next to `stmt`, at the same indent, runs as part of a label. */
function isInStory(stmt: StatementLine, stmts: StatementLine[]): boolean {
  let top = stmt;
  while (top.parent) {
    top = top.parent;
    if (/^init\b/.test(top.code)) return false;
    if (top.kind === "label" || /^translate\b/.test(top.code)) return true;
  }
  // Unindented story lines are legal after an unindented label.
  return !DECLARATION.test(top.code) && stmts.some((s) => s.kind === "label" && s.start < top.start);
}

/** After the whole block `stmt` opens, skipping the elif/else that continue it. */
function afterBlock(stmts: StatementLine[], stmt: StatementLine, note?: string): InsertPosition | null {
  if (!isInStory(stmt, stmts)) return null;
  let end = statementBlockEnd(stmts, stmts.indexOf(stmt));
  for (;;) {
    const nextIdx = stmts.findIndex((s) => s.start > end);
    if (nextIdx < 0 || stmts[nextIdx].indent !== stmt.indent || !isElseBranch(stmts[nextIdx])) break;
    end = statementBlockEnd(stmts, nextIdx);
  }
  return { afterLine: end + 1, indent: stmt.indent, ...(note ? { note } : {}) };
}

/** Same as afterBlock, but moves out to the nearest block that story statements may follow. */
function afterLegalBlock(stmts: StatementLine[], stmt: StatementLine): InsertPosition | null | undefined {
  let other: StatementLine | null = null;
  for (let s: StatementLine | null = stmt; s; s = s.parent) if (s.kind === "other") other = s;
  const block = other ?? stmt;
  if (block.parent?.kind === "menu" && block.kind !== "choice") {
    return afterBlock(stmts, block.parent, "메뉴 안에는 넣을 수 없어 메뉴 뒤에 넣었습니다");
  }
  if (block.kind === "menu") return afterBlock(stmts, block, "메뉴 안에는 넣을 수 없어 메뉴 뒤에 넣었습니다");
  if (other) return afterBlock(stmts, other, "이 블록 안에는 넣을 수 없어 블록 뒤에 넣었습니다");
  return undefined;
}

function positionAt(stmts: StatementLine[], stmt: StatementLine): InsertPosition | null {
  const outside = afterLegalBlock(stmts, stmt);
  if (outside !== undefined) return outside;
  if (stmt.kind === "none") return isInStory(stmt, stmts) ? { afterLine: stmt.end + 1, indent: stmt.indent } : null;
  if (/^init\b/.test(stmt.code)) return null;
  if (stmt.kind !== "label" && !/^translate\b/.test(stmt.code) && !isInStory(stmt, stmts)) return null;
  const body = stmts[stmts.indexOf(stmt) + 1];
  return { afterLine: stmt.end + 1, indent: body && body.indent > stmt.indent ? body.indent : stmt.indent + 4 };
}

/**
 * Where a story statement (scene/show/play/dialogue) inserted at cursor `line` (1-based) keeps the script valid.
 * Null means none can go there: tell the user and change nothing.
 */
export function computeInsertPosition(source: string, line: number): InsertPosition | null {
  const { lines } = splitLinesPreserve(source);
  if (lines.length === 0) return null;
  lines[0] = lines[0].replace(/^\uFEFF/, "");
  const cursor = Math.min(Math.max(1, Math.floor(line) || 1), lines.length);
  const stmts = scanStatements(lines);
  let idx = stmts.length - 1;
  while (idx >= 0 && stmts[idx].start > cursor - 1) idx -= 1;
  if (idx < 0) return null;
  const stmt = stmts[idx];
  if (cursor - 1 <= stmt.end) return positionAt(stmts, stmt);

  // Blank or comment line: belongs to the preceding statement's block, or to an outer one if indented less.
  const text = lines[cursor - 1];
  const next = stmts[idx + 1];
  let owner = stmt;
  if (text.length > 0) {
    const level = Math.max(leadingSpaces(text), next?.indent ?? 0);
    while (owner.indent > level && owner.parent && owner.parent.kind !== "label") owner = owner.parent;
  }
  let pos: InsertPosition | null;
  if (owner === stmt) {
    pos = positionAt(stmts, stmt);
  } else if (owner.kind === "choice" && owner.parent) {
    pos = afterBlock(stmts, owner.parent, "메뉴 안에는 넣을 수 없어 메뉴 뒤에 넣었습니다");
  } else {
    const outside = afterLegalBlock(stmts, owner);
    pos = outside === undefined ? afterBlock(stmts, owner) : outside;
  }
  return pos && { ...pos, afterLine: Math.max(pos.afterLine, cursor) };
}

/** Shifts a snippet so its outermost line sits at `indent`, keeping relative indentation. */
export function reindentSnippet(snippet: string, indent: number): string {
  const lines = snippet.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
  const widths = lines.filter((l) => l.trim()).map(leadingSpaces);
  const base = widths.length > 0 ? Math.min(...widths) : 0;
  return lines
    .map((l) => (l.trim() ? " ".repeat(indent + leadingSpaces(l) - base) + l.trimStart() : ""))
    .join("\n");
}

/** `base` if free, otherwise `base_2`, `base_3`, ... */
export function uniqueLabelName(base: string, existing: Iterable<string>): string {
  const used = new Set(existing);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

/** All names a jump can reach: labels (local ones also as `global.local`) and named menus. */
export function collectLabelNames(files: Record<string, string>): Set<string> {
  const names = new Set<string>();
  for (const content of Object.values(files)) {
    let globalName = "";
    // 블록 목록은 메뉴를 한 행으로 묶으므로, 메뉴 안에 든 메뉴 이름까지 문장 단위로 모은다.
    for (const stmt of scanStatements(splitLinesPreserve(content.replace(/^\uFEFF/, "")).lines)) {
      if (stmt.inOther || (stmt.kind !== "label" && stmt.kind !== "menu")) continue;
      const name = stmt.code.match(/^(?:label|menu)\s+([^\s:(]+)/)?.[1];
      if (!name) continue;
      names.add(name);
      if (name.startsWith(".")) {
        if (globalName) names.add(globalName + name);
      } else {
        globalName = name.split(".")[0];
      }
    }
  }
  return names;
}
