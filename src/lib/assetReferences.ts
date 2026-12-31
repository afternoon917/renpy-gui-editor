/** 스크립트 문자열 안의 에셋 경로 참조를 찾고 바꾼다. */

export interface AssetPathReference {
  file: string;
  line: number;
  text: string;
}

interface Hit {
  start: number;
  end: number;
  replacement: string;
}

interface StringSpan {
  start: number;
  end: number;
}

function stringSpans(source: string): StringSpan[] {
  const spans: StringSpan[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "#") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch !== '"' && ch !== "'" && ch !== "`") {
      i += 1;
      continue;
    }
    const quote = source.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
    const start = i + quote.length;
    let j = start;
    while (j < source.length && !source.startsWith(quote, j)) j += source[j] === "\\" ? 2 : 1;
    const end = Math.min(j, source.length);
    spans.push({ start, end });
    i = end + quote.length;
  }
  return spans;
}

/**
 * 같은 파일을 가리키는 표기: 전체 경로, game/ 접두, 검색 폴더(images/, audio/) 생략.
 * 생략한 경로에 다른 에셋이 있으면 Ren'Py는 그 파일을 먼저 찾으므로 참조로 보지 않는다.
 */
function pathForms(from: string, to: string, assets?: ReadonlySet<string>): Map<string, string> {
  const forms = new Map<string, string>([
    [from, to],
    [`game/${from}`, `game/${to}`],
  ]);
  for (const dir of ["images/", "audio/"]) {
    if (from.startsWith(dir) && !assets?.has(from.slice(dir.length))) {
      forms.set(from.slice(dir.length), to.startsWith(dir) ? to.slice(dir.length) : to);
    }
  }
  return forms;
}

function findHits(source: string, from: string, to: string, assets?: ReadonlySet<string>): Hit[] {
  const forms = pathForms(from, to, assets);
  const hits: Hit[] = [];
  for (const span of stringSpans(source)) {
    const body = source.slice(span.start, span.end);
    // 오디오 구간 지정: "<from 5 to 10>audio/theme.ogg"
    const lead = body.match(/^\s*(?:<[^>]*>\s*)?/)?.[0].length ?? 0;
    const path = body.slice(lead).trimEnd();
    const direct = forms.get(path);
    if (direct !== undefined) {
      hits.push({ start: span.start + lead, end: span.start + lead + path.length, replacement: direct });
      continue;
    }
    for (const m of body.matchAll(/\{image=([^}]+)\}/g)) {
      const next = forms.get(m[1].trim());
      if (next === undefined) continue;
      const start = span.start + m.index + "{image=".length;
      hits.push({ start, end: start + m[1].length, replacement: next });
    }
  }
  return hits;
}

/** assets는 프로젝트에 있는 에셋 경로 전체(이동 전 기준)다. */
export function findAssetPathReferences(
  files: Record<string, string>,
  rel: string,
  assets?: ReadonlySet<string>,
): AssetPathReference[] {
  const out: AssetPathReference[] = [];
  for (const file of Object.keys(files).sort()) {
    const source = files[file];
    for (const hit of findHits(source, rel, rel, assets)) {
      const lineStart = source.lastIndexOf("\n", hit.start - 1) + 1;
      const lineEnd = source.indexOf("\n", hit.start);
      out.push({
        file,
        line: source.slice(0, hit.start).split("\n").length,
        text: source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd).trim(),
      });
    }
  }
  return out;
}

export function replaceAssetPathReferences(
  source: string,
  from: string,
  to: string,
  assets?: ReadonlySet<string>,
): { content: string; count: number } {
  const hits = findHits(source, from, to, assets);
  let content = source;
  for (const hit of [...hits].reverse()) {
    content = content.slice(0, hit.start) + hit.replacement + content.slice(hit.end);
  }
  return { content, count: hits.length };
}
