import { collectLabelNames, computeInsertPosition, reindentSnippet, uniqueLabelName } from "./insertPosition";

export interface SnippetPlacement {
  afterLine: number;
  text: string;
  /** 커서로 옮길 줄 (삽입된 첫 코드 줄) */
  focusLine: number;
  where: "cursor" | "top" | "end";
}

/** 여러 줄에 걸친 괄호·문자열까지 포함한 문장의 마지막 줄(0부터) */
function statementEnd(lines: string[], start: number): number {
  let depth = 0;
  let quote = "";
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    for (let c = 0; c < line.length; c += 1) {
      if (quote) {
        if (line[c] === "\\") c += 1;
        else if (line.startsWith(quote, c)) {
          c += quote.length - 1;
          quote = "";
        }
        continue;
      }
      const ch = line[c];
      if (ch === "#") break;
      if (ch === '"' || ch === "'") {
        quote = line.startsWith(ch.repeat(3), c) ? ch.repeat(3) : ch;
        c += quote.length - 1;
      } else if ("([{".includes(ch)) depth += 1;
      else if (")]}".includes(ch)) depth -= 1;
    }
    if (!quote && depth <= 0) return i;
  }
  return lines.length - 1;
}

/** 파일 앞쪽 define/default/image 묶음의 마지막 줄 번호. 없으면 0. */
export function topLevelDeclarationLine(source: string): number {
  const lines = source.split(/\r\n|\r|\n/);
  let last = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i += 1;
      continue;
    }
    if (!/^\uFEFF?(define|default|image|init\s+offset)\b/.test(line)) break;
    let end = statementEnd(lines, i);
    // image 문의 ATL 본문
    for (let j = end + 1; j < lines.length && (!lines[j].trim() || /^\s/.test(lines[j])); j += 1) {
      if (lines[j].trim()) end = j;
    }
    last = end + 1;
    i = end + 1;
  }
  return last;
}

/** 스니펫 종류에 따라 스크립트가 깨지지 않는 삽입 위치를 고른다. null이면 삽입할 수 없다. */
export function placeSnippet(
  source: string,
  cursorLine: number,
  snippet: string,
  allFiles: Record<string, string>,
): SnippetPlacement | null {
  const first = snippet.split("\n").find((l) => l.trim() && !l.trim().startsWith("#"))?.trim() ?? "";
  if (/^(define|default|image)\b/.test(first)) {
    const afterLine = topLevelDeclarationLine(source);
    return { afterLine, text: reindentSnippet(snippet, 0), focusLine: afterLine + 1, where: "top" };
  }
  if (/^label\s/.test(first)) {
    const names = collectLabelNames(allFiles);
    const text = reindentSnippet(snippet, 0).replace(
      /^(label\s+)([\w.]+)/gm,
      (_m: string, head: string, name: string) => {
        const unique = uniqueLabelName(name, names);
        names.add(unique);
        return head + unique;
      },
    );
    const lines = source.split(/\r\n|\r|\n/);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const gap = lines.length > 0;
    return {
      afterLine: lines.length,
      text: gap ? `\n${text}` : text,
      focusLine: lines.length + (gap ? 2 : 1),
      where: "end",
    };
  }
  const pos = computeInsertPosition(source, cursorLine);
  if (!pos) return null;
  return {
    afterLine: pos.afterLine,
    text: reindentSnippet(snippet, pos.indent),
    focusLine: pos.afterLine + 1,
    where: "cursor",
  };
}
