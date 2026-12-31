import type { CharacterDef } from "./types";

const PYTHON_KEYWORDS = new Set(
  ("False None True and as assert async await break class continue def del elif else except finally for from " +
    "global if import in is lambda nonlocal not or pass raise return try while with yield").split(" "),
);
/** 화자 이름으로 쓰면 Ren'Py 문장이나 기본 이름공간과 충돌하는 단어 */
const RENPY_RESERVED = new Set(
  ("at behind call camera default define expression extend hide image init jump label layeredimage menu nvl onlayer " +
    "pause play python queue rpy scene screen show stop style testcase transform translate voice window zorder " +
    "audio build config gui persistent preferences renpy store").split(" "),
);

/** define/default로 이미 쓰인 이름 (tl/ 파일 제외) */
export function collectDefinedNames(files: Record<string, string>): Set<string> {
  const names = new Set<string>();
  for (const [file, content] of Object.entries(files)) {
    if (file.startsWith("tl/")) continue;
    for (const m of content.matchAll(/^\uFEFF?(?:define|default)[ \t]+(?:-?\d+[ \t]+)?([\p{L}\p{N}\p{M}_.]+)[ \t]*=/gmu)) {
      names.add(m[1].replace(/^store\./, ""));
    }
  }
  return names;
}

/** 새 캐릭터 변수명의 문제를 설명한다. 쓸 수 있으면 null. */
export function characterNameError(name: string, existing: Iterable<string>): string | null {
  if (!name) return "변수명을 입력하세요.";
  const parts = name.split(".");
  if (!parts.every((p) => /^[\p{L}\p{Nl}_][\p{L}\p{Nl}\p{M}\p{Nd}\p{Pc}]*$/u.test(p))) {
    return "변수명은 글자나 _로 시작하고 글자·숫자·_만 쓸 수 있습니다 (공백 불가).";
  }
  const reserved = parts.find((p) => PYTHON_KEYWORDS.has(p)) ?? (parts.length === 1 && RENPY_RESERVED.has(name) ? name : null);
  if (reserved) return `'${reserved}'은(는) 예약어라 변수명으로 쓸 수 없습니다.`;
  if (new Set(existing).has(name.replace(/^store\./, ""))) return `'${name}'은(는) 이미 정의된 이름입니다.`;
  return null;
}

/** Character(...)의 color 인자 원문. 색을 지정하지 않았으면 null. */
export function characterColorSource(defineLine: string): string | null {
  const open = defineLine.indexOf("Character(");
  if (open < 0) return null;
  const args: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (let i = open + "Character(".length; i < defineLine.length; i += 1) {
    const ch = defineLine[i];
    if (quote) {
      if (ch === "\\") current += defineLine[i++];
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if ("([{".includes(ch)) depth += 1;
    else if (")]}".includes(ch)) {
      if (depth === 0) break;
      depth -= 1;
    } else if (ch === "," && depth === 0) {
      args.push(current);
      current = "";
      continue;
    }
    current += defineLine[i] ?? "";
  }
  args.push(current);
  for (const arg of args) {
    const m = arg.match(/^\s*color\s*=(?!=)\s*(.+?)\s*$/);
    if (m) return m[1];
  }
  return null;
}

/** 저장본 기준 캐릭터 목록에서 `file`의 정의를 편집 중인 버퍼의 정의로 바꾼다. */
export function mergeFileCharacters(all: CharacterDef[], file: string, fromBuffer: CharacterDef[]): CharacterDef[] {
  return [...all.filter((c) => c.file !== file), ...fromBuffer].sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
  );
}
