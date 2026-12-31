import type {
  BlockEditPatch,
  BlockKind,
  CharacterDef,
  FlowEdge,
  FlowGraph,
  FlowNode,
  GraphWarning,
  ImageAsset,
  MenuChoice,
  ProjectIndex,
  SceneState,
  ScriptBlock,
  StageCharacter,
} from "./types";

const KEYWORDS = new Set([
  "if", "elif", "else", "while", "for", "return", "define", "default", "image", "play",
  "stop", "queue", "scene", "show", "hide", "with", "label", "jump", "call", "menu", "python",
  "init", "screen", "transform", "style", "text", "textbutton", "add", "use", "window",
  "pause", "voice", "$", "import", "from", "class", "def", "pass", "renpy",
]);

export function leadingSpaces(line: string): number {
  let c = 0;
  for (const ch of line) {
    if (ch === " ") c += 1;
    else if (ch === "\t") c += 4;
    else break;
  }
  return c;
}

export function splitLinesPreserve(source: string): { lines: string[]; newline: string; endsWithNewline: boolean } {
  if (source.length === 0) {
    return { lines: [], newline: "\n", endsWithNewline: false };
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const endsWithNewline = source.endsWith("\n");
  const lines = source.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
  if (endsWithNewline) lines.pop();
  return { lines, newline, endsWithNewline };
}

function splitPatchLines(text: string): string[] {
  const trimmed = text.endsWith("\r\n") ? text.slice(0, -2) : text.endsWith("\n") ? text.slice(0, -1) : text;
  return trimmed.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
}

function joinLines(lines: string[], newline: string, endsWithNewline: boolean): string {
  if (lines.length === 0) return "";
  return lines.join(newline) + (endsWithNewline ? newline : "");
}

/**
 * Escapes with a meaning in Ren'Py text (`\%` `\{` `\[` `\ ` `\uXXXX`) stay verbatim in the decoded value,
 * so the form shows them as typed in the script and they can be written back unchanged.
 */
function isKeptEscape(s: string, idx: number): boolean {
  const ch = s[idx];
  if (ch === "%" || ch === "{" || ch === "[" || ch === " ") return true;
  return ch === "u" && /[0-9a-fA-F]/.test(s[idx + 1] ?? "");
}

function backslashRunEnd(s: string, start: number): number {
  let end = start;
  while (s[end] === "\\") end += 1;
  return end;
}

function parseQuotedString(s: string): { value: string; consumed: number } | null {
  if (!s || (s[0] !== '"' && s[0] !== "'")) return null;
  const quote = s[0];
  let out = "";
  let i = 1;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") {
      const end = backslashRunEnd(s, i);
      const run = end - i;
      i = end;
      if (isKeptEscape(s, end)) {
        out += "\\".repeat(run);
        continue;
      }
      out += "\\".repeat(Math.floor(run / 2));
      if (run % 2 === 1) {
        if (end >= s.length) return null;
        const esc = String.fromCodePoint(s.codePointAt(end)!);
        out += esc === "n" ? "\n" : esc === "t" ? "\t" : esc === "r" ? "\r" : esc;
        i += esc.length;
      }
      continue;
    }
    if (ch === quote) return { value: out, consumed: i + 1 };
    out += ch;
    i += 1;
  }
  return null;
}

export function escapeRenpyString(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") {
      const end = backslashRunEnd(s, i);
      out += "\\".repeat(isKeptEscape(s, end) ? end - i : (end - i) * 2);
      i = end;
      continue;
    }
    if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else out += ch;
    i += 1;
  }
  return out;
}

/** Quotes `value`, reusing the original literal verbatim when its value did not change. */
function quoteLiteral(value: string, original?: string | null): string {
  if (original) {
    const q = parseQuotedString(original);
    if (q && q.value === value) return original.slice(0, q.consumed);
  }
  return `"${escapeRenpyString(value)}"`;
}

export function stripInlineComment(s: string): string {
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "#") return s.slice(0, i).trimEnd();
  }
  return s.trimEnd();
}

function rfindOutsideQuotes(s: string, needle: string): number {
  let quote: string | null = null;
  let escaped = false;
  let found = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (s.startsWith(needle, i)) {
      found = i;
      i += needle.length - 1;
    }
  }
  return found;
}

function splitWithClause(s: string): [string, string | null] {
  const lastWith = rfindOutsideQuotes(s, " with ");
  if (lastWith >= 0) {
    const trans = s.slice(lastWith + 6).trim();
    if (trans) return [s.slice(0, lastWith).trim(), trans];
  }
  return [s.trim(), null];
}

function extractKeywordString(args: string, key: string): string | null {
  for (const arg of splitTopLevelArgs(args)) {
    const kw = splitTopLevelKwarg(arg);
    if (kw && kw[0] === key) return isQuotedLiteral(kw[1]) ? (parseQuotedString(kw[1])?.value ?? null) : null;
  }
  return null;
}

export function normalizeSpec(s: string): string {
  return s.trim().normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

/** Ren'Py names an image after its lowercased file name only: folders, `_` and `-` have no meaning. */
export function deriveImageSpec(relPath: string): { spec: string; tag: string; attrs: string[] } {
  const base = relPath.replace(/\\/g, "/").split("/").pop() ?? relPath;
  const dot = base.lastIndexOf(".");
  const noExt = (dot >= 0 ? base.slice(0, dot) : base).replace(/@[0-9]+(\.[0-9]+)?$/, "");
  const spec = normalizeSpec(noExt);
  if (!spec) return { spec: "image", tag: "image", attrs: [] };
  const parts = spec.split(" ");
  return { spec, tag: parts[0], attrs: parts.slice(1) };
}

function parseDialogue(noComment: string): Extract<BlockKind, { type: "dialogue" }> | null {
  const [body, transition] = splitWithClause(noComment);
  if (body.startsWith('"') || body.startsWith("'")) {
    const q = parseQuotedString(body);
    if (q && body.slice(q.consumed).trim() === "") {
      return { type: "dialogue", speaker: null, attrs: [], text: q.value, transition };
    }
  } else {
    const qIdx = body.search(/['"]/);
    if (qIdx > 0) {
      const prefix = body.slice(0, qIdx).trim().split(/\s+/);
      const speaker = prefix[0];
      if (!KEYWORDS.has(speaker) && !speaker.endsWith(":") && !speaker.includes("=") && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(speaker)) {
        const q = parseQuotedString(body.slice(qIdx));
        if (q && body.slice(qIdx + q.consumed).trim() === "") {
          const attrs: string[] = [];
          for (const t of prefix.slice(1)) {
            if (t.startsWith("(")) break;
            attrs.push(t);
          }
          return { type: "dialogue", speaker, attrs, text: q.value, transition };
        }
      }
    }
  }
  return null;
}

function parseSingle(trimmed: string): BlockKind {
  const noComment = stripInlineComment(trimmed).trim();
  if (!noComment) {
    return { type: "raw_code", summary: trimmed.startsWith("#") ? trimmed : "" };
  }
  if (noComment.startsWith("label ") && noComment.endsWith(":")) {
    const name = noComment.slice(6, -1).split("(")[0].trim();
    if (name) return { type: "label", name };
  }
  if (noComment.startsWith("define ")) {
    const eq = noComment.indexOf("=");
    if (eq > 7) {
      const varName = noComment.slice(7, eq).trim();
      const rhs = noComment.slice(eq + 1).trim();
      if (varName && !varName.includes(".") && !varName.includes(" ") && rhs.startsWith("Character(") && rhs.endsWith(")")) {
        const inner = rhs.slice(10, -1).trim();
        const nameSrc = inner.startsWith("_(") ? inner.slice(2).trimStart() : inner;
        let displayName: string | null = null;
        if (nameSrc.startsWith('"') || nameSrc.startsWith("'")) {
          const parsed = parseQuotedString(nameSrc);
          if (parsed) displayName = parsed.value;
        } else if (inner.startsWith("None") && (inner.length === 4 || /[, \t]/.test(inner[4]))) {
          displayName = "";
        }
        if (displayName !== null) {
          return {
            type: "define_character",
            var_name: varName,
            display_name: displayName,
            color: extractKeywordString(inner, "color"),
            image_tag: extractKeywordString(inner, "image"),
          };
        }
      }
    }
  }
  if (noComment.startsWith("image ") && noComment.includes("=")) {
    const eq = noComment.indexOf("=");
    const parts = noComment.slice(6, eq).trim().split(/\s+/).filter(Boolean);
    if (parts.length > 0) {
      return { type: "define_image", tag: parts[0], attrs: parts.slice(1), expr: noComment.slice(eq + 1).trim() };
    }
  }
  if (noComment.startsWith("scene ")) {
    const [spec, transition] = splitWithClause(noComment.slice(6));
    if (!spec.endsWith(":")) return { type: "scene", image_spec: spec, transition };
  }
  if (noComment.startsWith("show ")) {
    const rest = noComment.slice(5);
    if (!rest.startsWith("screen ") && !rest.startsWith("text ") && !rest.endsWith(":")) {
      const [body, transition] = splitWithClause(rest);
      const atIdx = rfindOutsideQuotes(body, " at ");
      if (atIdx >= 0) {
        return { type: "show", image_spec: body.slice(0, atIdx).trim(), position: body.slice(atIdx + 4).trim(), transition };
      }
      return { type: "show", image_spec: body.trim(), position: null, transition };
    }
  }
  if (noComment.startsWith("hide ")) {
    const rest = noComment.slice(5);
    if (!rest.startsWith("screen ") && !rest.endsWith(":")) {
      const [tag, transition] = splitWithClause(rest);
      return { type: "hide", tag, transition };
    }
  }
  if (noComment.startsWith("with ")) {
    const effect = noComment.slice(5).trim();
    if (effect && !effect.endsWith(":")) {
      return { type: "transition", effect };
    }
  }
  const audioTokens = noComment.split(/\s+/);
  if (
    audioTokens.length >= 2 &&
    (audioTokens[0] === "play" || audioTokens[0] === "stop" || audioTokens[0] === "queue") &&
    (audioTokens[1] === "music" || audioTokens[1] === "sound" || audioTokens[1] === "voice")
  ) {
    const action = audioTokens[0];
    const channel = audioTokens[1];
    if (action === "stop") {
      const foIdx = audioTokens.indexOf("fadeout");
      return {
        type: "audio",
        action,
        channel,
        file: null,
        fadein: null,
        fadeout: foIdx >= 0 ? (audioTokens[foIdx + 1] ?? null) : null,
        loop_audio: null,
      };
    }
    const after = noComment.slice(action.length).trimStart().slice(channel.length).trimStart();
    const q = parseQuotedString(after);
    if (q) {
      const tail = after.slice(q.consumed).trim().split(/\s+/).filter(Boolean);
      let fadein: string | null = null;
      let fadeout: string | null = null;
      let loopAudio: boolean | null = null;
      for (let ti = 0; ti < tail.length; ti++) {
        if (tail[ti] === "fadein") {
          fadein = tail[ti + 1] ?? null;
          ti += 1;
        } else if (tail[ti] === "fadeout") {
          fadeout = tail[ti + 1] ?? null;
          ti += 1;
        } else if (tail[ti] === "loop") {
          loopAudio = true;
        } else if (tail[ti] === "noloop") {
          loopAudio = false;
        }
      }
      return {
        type: "audio",
        action,
        channel,
        file: q.value,
        fadein,
        fadeout,
        loop_audio: loopAudio,
      };
    }
  }
  if (noComment.startsWith("jump ")) {
    return { type: "jump", target: noComment.slice(5).trim() };
  }
  if (noComment.startsWith("call ")) {
    const target = extractCallTarget(noComment.slice(5));
    if (target) return { type: "call", target };
  }
  if (noComment === "return" || noComment.startsWith("return ")) {
    return { type: "return" };
  }
  const dlg = parseDialogue(noComment);
  if (dlg) return dlg;
  return { type: "raw_code", summary: noComment.slice(0, 72) };
}

export function parseScript(source: string): ScriptBlock[] {
  const cleanSource = source.startsWith("\uFEFF") ? source.slice(1) : source;
  const { lines } = splitLinesPreserve(cleanSource);
  const blocks: ScriptBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    const noComment = stripInlineComment(trimmed).trim();
    const indent = leadingSpaces(line);
    if (!trimmed) {
      i += 1;
      continue;
    }

    const isNonStoryBlock =
      noComment === "python:" ||
      (noComment.startsWith("python ") && noComment.endsWith(":")) ||
      (noComment.startsWith("init ") && noComment.includes("python") && noComment.endsWith(":")) ||
      (noComment.startsWith("screen ") && noComment.endsWith(":")) ||
      (noComment.startsWith("transform ") && noComment.endsWith(":")) ||
      (noComment.startsWith("style ") && noComment.endsWith(":"));
    if (isNonStoryBlock) {
      const start = i;
      let end = i;
      i += 1;
      while (i < lines.length) {
        const lt = lines[i].trim();
        if (!lt || lt.startsWith("#")) {
          let look = i + 1;
          let inside = false;
          while (look < lines.length) {
            const nt = lines[look].trim();
            if (nt && !nt.startsWith("#")) {
              inside = leadingSpaces(lines[look]) > indent;
              break;
            }
            look += 1;
          }
          if (inside) {
            end = i;
            i += 1;
            continue;
          }
          break;
        }
        if (leadingSpaces(lines[i]) <= indent) break;
        end = i;
        i += 1;
      }
      blocks.push({
        start_line: start + 1,
        end_line: end + 1,
        indent,
        raw_text: lines.slice(start, end + 1).join("\n"),
        kind: { type: "raw_code", summary: noComment },
      });
      continue;
    }

    if (noComment === "menu:" || (noComment.startsWith("menu ") && noComment.endsWith(":"))) {
      let end = i;
      let k = i + 1;
      while (k < lines.length) {
        const lt = lines[k].trim();
        if (!lt || lt.startsWith("#")) {
          let look = k + 1;
          let inside = false;
          while (look < lines.length) {
            const nt = lines[look].trim();
            if (nt && !nt.startsWith("#")) {
              inside = leadingSpaces(lines[look]) > indent;
              break;
            }
            look += 1;
          }
          if (inside) {
            end = k;
            k += 1;
            continue;
          }
          break;
        }
        if (leadingSpaces(lines[k]) <= indent) break;
        end = k;
        k += 1;
      }
      let caption: string | null = null;
      let captionSpeaker: string | null = null;
      const choices: MenuChoice[] = [];
      let choiceIndent: number | null = null;
      let j = i + 1;
      while (j <= end) {
        const jt = stripInlineComment(lines[j].trim()).trim();
        if (!jt || jt.startsWith("#")) {
          j += 1;
          continue;
        }
        const jInd = leadingSpaces(lines[j]);
        if (choiceIndent === null) choiceIndent = jInd;
        if (jInd === choiceIndent) {
          if ((jt.startsWith('"') || jt.startsWith("'")) && jt.endsWith(":")) {
            const q = parseQuotedString(jt);
            if (q) {
              let rem = jt.slice(q.consumed).trim();
              if (rem.startsWith("(")) {
                const closeIdx = findMatchingParen(rem, 0);
                if (closeIdx >= 0) rem = rem.slice(closeIdx + 1).trimStart();
              }
              const cond = rem.startsWith("if ") ? rem.slice(3, -1).trim() : null;
              let cEnd = j;
              let jumpTarget: string | null = null;
              let callTarget: string | null = null;
              let bodyIndent: number | null = null;
              let m = j + 1;
              while (m <= end) {
                const mt = stripInlineComment(lines[m].trim()).trim();
                if (mt && !mt.startsWith("#")) {
                  const mInd = leadingSpaces(lines[m]);
                  if (mInd <= jInd) break;
                  if (bodyIndent === null) bodyIndent = mInd;
                  // Only direct children of the choice are editable; nested jumps belong to their own block.
                  if (mInd === bodyIndent) {
                    if (mt.startsWith("jump ") && !jumpTarget) jumpTarget = mt.slice(5).trim();
                    else if (mt.startsWith("call ") && !callTarget) {
                      callTarget = extractCallTarget(mt.slice(5));
                    }
                  }
                  cEnd = m;
                }
                m += 1;
              }
              choices.push({
                text: q.value,
                condition: cond,
                start_line: j + 1,
                end_line: cEnd + 1,
                jump_target: jumpTarget,
                call_target: callTarget,
              });
              j = m;
              continue;
            }
          } else {
            const capDlg = parseDialogue(jt);
            if (capDlg) {
              caption = capDlg.text;
              captionSpeaker = capDlg.speaker;
            }
          }
        }
        j += 1;
      }
      blocks.push({
        start_line: i + 1,
        end_line: end + 1,
        indent,
        raw_text: lines.slice(i, end + 1).join("\n"),
        kind: { type: "menu", caption, caption_speaker: captionSpeaker, choices },
      });
      i = end + 1;
      continue;
    }

    blocks.push({
      start_line: i + 1,
      end_line: i + 1,
      indent,
      raw_text: line,
      kind: parseSingle(trimmed),
    });
    i += 1;
  }

  return blocks;
}

/** Length of a Ren'Py word (identifier) at the start of `s`, 0 if there is none. */
function wordLength(s: string): number {
  return s.match(/^[A-Za-z_\u00a0-\ufffd][A-Za-z0-9_\u00a0-\ufffd]*/)?.[0].replace(/\s.*$/, "").length ?? 0;
}

/** Splits `name`, `.local` or `global.local` from what follows it; null if `s` has no valid label name. */
function splitLabelName(s: string): [string, string] | null {
  let len = 0;
  if (s[0] !== ".") {
    len = wordLength(s);
    if (len === 0) return null;
  }
  if (s[len] === ".") {
    const local = wordLength(s.slice(len + 1));
    if (local === 0) return null;
    len += 1 + local;
  }
  return [s.slice(0, len), s.slice(len)];
}

function skipParenGroup(s: string): string | null {
  const t = s.trimStart();
  if (!t.startsWith("(")) return s;
  const close = findMatchingParen(t, 0);
  return close >= 0 ? t.slice(close + 1) : null;
}

function isValidLabelName(name: string): boolean {
  const split = splitLabelName(name.trim());
  return split !== null && skipParenGroup(split[1])?.trim() === "";
}

function isValidJumpTarget(target: string): boolean {
  const t = target.trim();
  if (/^expression\s/.test(t)) return true;
  return splitLabelName(t)?.[1] === "";
}

function isValidCallTarget(target: string): boolean {
  const t = target.trim();
  if (/^(expression|screen)\s/.test(t)) return true;
  const split = splitLabelName(t);
  const rest = split && skipParenGroup(split[1]);
  if (rest === null) return false;
  if (rest.trim() === "") return true;
  const from = rest.match(/^\s*from\s+(.*)$/);
  return from !== null && (rest !== split![1] || /^\s/.test(rest)) && splitLabelName(from[1].trim())?.[1] === "";
}

function assertValidKind(kind: BlockKind): void {
  if (kind.type === "label" && !isValidLabelName(kind.name)) {
    throw new Error(`라벨 이름으로 쓸 수 없습니다: '${kind.name}' (공백과 특수 문자는 사용할 수 없습니다)`);
  }
  if (kind.type === "jump" && !isValidJumpTarget(kind.target)) {
    throw new Error(`jump 대상 라벨 이름이 올바르지 않습니다: '${kind.target}'`);
  }
  if (kind.type === "call" && !isValidCallTarget(kind.target)) {
    throw new Error(`call 대상 라벨 이름이 올바르지 않습니다: '${kind.target}'`);
  }
  if (kind.type === "menu") {
    if (kind.choices.length === 0) {
      throw new Error("메뉴에는 선택지가 최소 1개 필요합니다. 메뉴를 없애려면 블록을 삭제하세요.");
    }
    for (const ch of kind.choices) {
      if (ch.jump_target?.trim()) assertValidKind({ type: "jump", target: ch.jump_target });
      if (ch.call_target?.trim()) assertValidKind({ type: "call", target: ch.call_target });
    }
  }
}

export function formatBlock(kind: BlockKind, indent: number): string {
  assertValidKind(kind);
  const pad = " ".repeat(indent);
  switch (kind.type) {
    case "define_character": {
      const parts = [kind.display_name ? `"${escapeRenpyString(kind.display_name)}"` : "None"];
      if (kind.color?.trim()) parts.push(`color="${escapeRenpyString(kind.color.trim())}"`);
      if (kind.image_tag?.trim()) parts.push(`image="${escapeRenpyString(kind.image_tag.trim())}"`);
      return `${pad}define ${kind.var_name} = Character(${parts.join(", ")})`;
    }
    case "define_image":
      return `${pad}image ${[kind.tag, ...kind.attrs].join(" ")} = ${kind.expr}`;
    case "label":
      return `${pad}label ${kind.name.trim()}:`;
    case "scene":
      return `${pad}scene ${kind.image_spec}${kind.transition?.trim() ? ` with ${kind.transition.trim()}` : ""}`;
    case "show":
      return `${pad}show ${kind.image_spec}${kind.position?.trim() ? ` at ${kind.position.trim()}` : ""}${kind.transition?.trim() ? ` with ${kind.transition.trim()}` : ""}`;
    case "hide":
      return `${pad}hide ${kind.tag}${kind.transition?.trim() ? ` with ${kind.transition.trim()}` : ""}`;
    case "transition":
      return `${pad}with ${kind.effect.trim()}`;
    case "audio":
      if (kind.action === "stop") {
        return `${pad}stop ${kind.channel}${kind.fadeout?.trim() ? ` fadeout ${kind.fadeout.trim()}` : ""}`;
      }
      return `${pad}${kind.action} ${kind.channel} "${escapeRenpyString(kind.file ?? "")}"${kind.fadein?.trim() ? ` fadein ${kind.fadein.trim()}` : ""}${kind.fadeout?.trim() ? ` fadeout ${kind.fadeout.trim()}` : ""}${kind.loop_audio === true ? " loop" : kind.loop_audio === false ? " noloop" : ""}`;
    case "dialogue": {
      const sp = kind.speaker?.trim();
      const head = sp ? `${sp}${kind.attrs.length ? " " + kind.attrs.join(" ") : ""} ` : "";
      return `${pad}${head}"${escapeRenpyString(kind.text)}"${kind.transition?.trim() ? ` with ${kind.transition.trim()}` : ""}`;
    }
    case "menu": {
      const out = [`${pad}menu:`];
      const cp = " ".repeat(indent + 4);
      const bp = " ".repeat(indent + 8);
      if (kind.caption?.trim()) {
        const sp = kind.caption_speaker?.trim();
        out.push(`${cp}${sp ? `${sp} ` : ""}"${escapeRenpyString(kind.caption)}"`);
      }
      for (const ch of kind.choices) {
        const cond = ch.condition?.trim() ? ` if ${ch.condition.trim()}` : "";
        out.push(`${cp}"${escapeRenpyString(ch.text)}"${cond}:`);
        if (ch.call_target?.trim()) out.push(`${bp}call ${ch.call_target.trim()}`);
        if (ch.jump_target?.trim()) out.push(`${bp}jump ${ch.jump_target.trim()}`);
        else if (!ch.call_target?.trim()) out.push(`${bp}pass`);
      }
      return out.join("\n");
    }
    case "jump":
      return `${pad}jump ${kind.target}`;
    case "call":
      return `${pad}call ${kind.target}`;
    case "return":
      return `${pad}return`;
    case "raw_code":
      return `${pad}${kind.summary}`;
  }
}

function leadingWs(line: string): string {
  const m = line.match(/^[ \t]*/);
  return m ? m[0] : "";
}

function extractTrailingComment(line: string): string {
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "#") {
      let wsStart = i;
      while (wsStart > 0 && (line[wsStart - 1] === " " || line[wsStart - 1] === "\t")) {
        wsStart -= 1;
      }
      return line.slice(wsStart);
    }
  }
  return "";
}

function findMatchingParen(s: string, openIdx: number): number {
  if (s[openIdx] !== "(") return -1;
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = openIdx; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0 && ch === ")") return i;
    }
  }
  return -1;
}

function splitTopLevelArgs(s: string): string[] {
  const args: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      args.push(s.slice(start, i));
      start = i + 1;
    }
  }
  args.push(s.slice(start));
  return args;
}

function splitTopLevelKwarg(arg: string): [string, string] | null {
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < arg.length; i++) {
    const ch = arg[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "=" && depth === 0) {
      return [arg.slice(0, i).trim(), arg.slice(i + 1).trim()];
    }
  }
  return null;
}

function extractCallTarget(rest: string): string | null {
  const trimmed = rest.trimStart();
  if (!trimmed || trimmed.startsWith("screen ") || trimmed.startsWith("expression ")) {
    return null;
  }
  const end = trimmed.search(/[(\s]/);
  const target = (end >= 0 ? trimmed.slice(0, end) : trimmed).trim();
  return target || null;
}

function isQuotedLiteral(val: string): boolean {
  const t = val.trim();
  return parseQuotedString(t)?.consumed === t.length;
}

function tokenizeRenpyCode(code: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < code.length) {
    while (i < code.length && /\s/.test(code[i])) i += 1;
    if (i >= code.length) break;
    const start = i;
    let depth = 0;
    let quote: string | null = null;
    let escaped = false;
    while (i < code.length) {
      const ch = code[i];
      if (escaped) {
        escaped = false;
        i += 1;
        continue;
      }
      if (quote) {
        if (ch === "\\") escaped = true;
        else if (ch === quote) quote = null;
        i += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i += 1;
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "{") {
        depth += 1;
        i += 1;
        continue;
      }
      if (ch === ")" || ch === "]" || ch === "}") {
        depth = Math.max(0, depth - 1);
        i += 1;
        continue;
      }
      if (/\s/.test(ch) && depth === 0) break;
      i += 1;
    }
    tokens.push(code.slice(start, i));
  }
  return tokens;
}

function patchCallLine(origLine: string, newTarget: string): string | null {
  const trailing = extractTrailingComment(origLine);
  const code = trailing ? origLine.slice(0, origLine.length - trailing.length) : origLine;
  const pad = leadingWs(code);
  const codeTrimmed = code.trim();
  if (!codeTrimmed.startsWith("call ")) return null;
  const restTrim = codeTrimmed.slice(5).trimStart();
  if (!restTrim || restTrim.startsWith("screen ") || restTrim.startsWith("expression ")) {
    return null;
  }
  const nameEnd = restTrim.search(/[(\s]/);
  let suffix = nameEnd >= 0 ? restTrim.slice(nameEnd) : "";
  const targetTrim = newTarget.trim();
  const isExpr = /^(expression|screen)\s/.test(targetTrim);
  if ((targetTrim.includes("(") || isExpr) && suffix.startsWith("(")) {
    const closeIdx = findMatchingParen(suffix, 0);
    if (closeIdx >= 0) suffix = suffix.slice(closeIdx + 1);
  }
  if (/[\s)]from\s/.test(targetTrim) || targetTrim.startsWith("screen ")) {
    suffix = suffix.replace(/\s*\bfrom\s+\S+\s*$/, "");
  }
  return `${pad}call ${targetTrim}${suffix}${trailing}`;
}

function patchAudioLine(
  origLine: string,
  kind: Extract<BlockKind, { type: "audio" }>,
): string | null {
  const trailing = extractTrailingComment(origLine);
  const code = trailing ? origLine.slice(0, origLine.length - trailing.length) : origLine;
  const pad = leadingWs(code);
  const tokens = tokenizeRenpyCode(code.trim());
  if (tokens.length < 2) return null;
  const origAction = tokens[0];
  const origChannel = tokens[1];
  if (
    (origAction !== "play" && origAction !== "stop" && origAction !== "queue") ||
    (origChannel !== "music" && origChannel !== "sound" && origChannel !== "voice")
  ) {
    return null;
  }
  if ((origAction === "stop") !== (kind.action === "stop")) return null;
  const outTokens = [kind.action, kind.channel];
  let idx = 2;
  if (kind.action !== "stop") {
    if (tokens.length < 3 || !isQuotedLiteral(tokens[2])) return null;
    outTokens.push(quoteLiteral(kind.file ?? "", tokens[2]));
    idx = 3;
  }

  const fadeinNorm = kind.fadein?.trim() || null;
  const fadeoutNorm = kind.fadeout?.trim() || null;
  let fadeinSeen = false;
  let fadeoutSeen = false;
  let loopSeen = false;

  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (tok === "fadein" && idx + 1 < tokens.length) {
      fadeinSeen = true;
      if (fadeinNorm) outTokens.push("fadein", fadeinNorm);
      idx += 2;
      continue;
    }
    if (tok === "fadeout" && idx + 1 < tokens.length) {
      fadeoutSeen = true;
      if (fadeoutNorm) outTokens.push("fadeout", fadeoutNorm);
      idx += 2;
      continue;
    }
    if (tok === "loop" || tok === "noloop") {
      loopSeen = true;
      if (kind.loop_audio === true) outTokens.push("loop");
      else if (kind.loop_audio === false) outTokens.push("noloop");
      idx += 1;
      continue;
    }
    outTokens.push(tok);
    idx += 1;
  }

  if (!fadeinSeen && fadeinNorm) outTokens.push("fadein", fadeinNorm);
  if (!fadeoutSeen && fadeoutNorm) outTokens.push("fadeout", fadeoutNorm);
  if (!loopSeen && kind.loop_audio === true) outTokens.push("loop");
  else if (!loopSeen && kind.loop_audio === false) outTokens.push("noloop");

  return `${pad}${outTokens.join(" ")}${trailing}`;
}

function patchChoiceHeaderLine(
  origHeader: string,
  origCond: string | null | undefined,
  newText: string,
  newCond: string | null | undefined,
): string | null {
  const hPad = leadingWs(origHeader);
  const hTrail = extractTrailingComment(origHeader);
  const code = hTrail ? origHeader.slice(0, origHeader.length - hTrail.length) : origHeader;
  const codeTrimmed = code.trim();
  const q = parseQuotedString(codeTrimmed);
  if (!q) return null;
  const afterQuote = codeTrimmed.slice(q.consumed);
  const origNorm = origCond?.trim() || null;
  const newNorm = newCond?.trim() || null;
  if (newNorm === origNorm) {
    return `${hPad}${quoteLiteral(newText, codeTrimmed)}${afterQuote}${hTrail}`;
  }
  const trimmedAfter = afterQuote.trimStart();
  const wsLen = afterQuote.length - trimmedAfter.length;
  let argsPrefix = "";
  if (trimmedAfter.startsWith("(")) {
    const closeIdx = findMatchingParen(trimmedAfter, 0);
    if (closeIdx >= 0) argsPrefix = afterQuote.slice(0, wsLen + closeIdx + 1);
  }
  const condPart = newNorm ? ` if ${newNorm}` : "";
  return `${hPad}${quoteLiteral(newText, codeTrimmed)}${argsPrefix}${condPart}:${hTrail}`;
}

function patchDefineCharacterLine(
  origLine: string,
  displayName: string,
  color: string | null,
  imageTag: string | null,
): string | null {
  const trailing = extractTrailingComment(origLine);
  const code = trailing ? origLine.slice(0, origLine.length - trailing.length) : origLine;
  const callPos = code.indexOf("Character(");
  if (callPos < 0) return null;
  const openParen = callPos + "Character".length;
  const closeParen = findMatchingParen(code, openParen);
  if (closeParen < 0 || code.slice(closeParen + 1).trim() !== "") return null;
  const inner = code.slice(openParen + 1, closeParen);
  const rawArgs = splitTopLevelArgs(inner);
  if (rawArgs.length === 0) return null;
  const firstTrim = rawArgs[0].trim();
  const hadTrWrap = firstTrim.startsWith("_(") && firstTrim.endsWith(")");
  const outArgs: string[] = [];
  const nameLiteral = hadTrWrap ? firstTrim.slice(2).trimStart() : firstTrim;
  if ((parseQuotedString(nameLiteral)?.value ?? (firstTrim === "None" ? "" : null)) === displayName) outArgs.push(firstTrim);
  else if (!displayName) outArgs.push("None");
  else if (hadTrWrap) outArgs.push(`_("${escapeRenpyString(displayName)}")`);
  else outArgs.push(`"${escapeRenpyString(displayName)}"`);

  const colorNorm = color?.trim() || null;
  const imgNorm = imageTag?.trim() || null;
  let colorSeen = false;
  let imgSeen = false;
  for (const raw of rawArgs.slice(1)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const kw = splitTopLevelKwarg(trimmed);
    if (kw) {
      if (kw[0] === "color") {
        colorSeen = true;
        if (colorNorm) outArgs.push(`color=${quoteLiteral(colorNorm, kw[1])}`);
        else if (!isQuotedLiteral(kw[1])) outArgs.push(trimmed);
        continue;
      }
      if (kw[0] === "image") {
        imgSeen = true;
        if (imgNorm) outArgs.push(`image=${quoteLiteral(imgNorm, kw[1])}`);
        else if (!isQuotedLiteral(kw[1])) outArgs.push(trimmed);
        continue;
      }
    }
    outArgs.push(trimmed);
  }
  if (!colorSeen && colorNorm) outArgs.push(`color="${escapeRenpyString(colorNorm)}"`);
  if (!imgSeen && imgNorm) outArgs.push(`image="${escapeRenpyString(imgNorm)}"`);
  return `${code.slice(0, callPos)}Character(${outArgs.join(", ")})${trailing}`;
}

function updateChoiceDirective(
  body: string[],
  keyword: "call" | "jump",
  origVal: string | null | undefined,
  newVal: string | null | undefined,
  bodyPad: string,
): void {
  const origNorm = origVal?.trim() || null;
  const newNorm = newVal?.trim() || null;
  if (origNorm === newNorm) return;
  const prefix = `${keyword} `;
  const codeOf = (line: string) => stripInlineComment(line.trim()).trim();
  const stmtIndices: number[] = [];
  body.forEach((line, i) => {
    if (codeOf(line)) stmtIndices.push(i);
  });
  // Statements nested deeper (if/else, menus) are not this choice's own jump or call.
  const direct = stmtIndices.filter((i) => leadingSpaces(body[i]) === leadingSpaces(body[stmtIndices[0]]));
  const matchIdx = direct.find((i) => {
    const kt = codeOf(body[i]);
    if (!kt.startsWith(prefix)) return false;
    return !(keyword === "call" && (kt.startsWith("call screen ") || kt.startsWith("call expression ")));
  });
  const replaceLine = (i: number) => {
    body[i] = `${leadingWs(body[i])}${keyword} ${newNorm}${extractTrailingComment(body[i])}`;
  };
  if (matchIdx !== undefined) {
    if (!newNorm) {
      body.splice(matchIdx, 1);
      return;
    }
    const patched = keyword === "call" ? patchCallLine(body[matchIdx], newNorm) : null;
    if (patched !== null) body[matchIdx] = patched;
    else replaceLine(matchIdx);
    return;
  }
  if (!newNorm) return;
  if (stmtIndices.length === 0) {
    body.push(`${bodyPad}${keyword} ${newNorm}`);
    return;
  }
  const lastDirect = direct[direct.length - 1];
  const lastCode = codeOf(body[lastDirect]);
  const endsWithReturn = /^return\b/.test(lastCode);
  if ((stmtIndices.length === 1 && lastCode === "pass") || (keyword === "jump" && endsWithReturn)) {
    replaceLine(lastDirect);
    return;
  }
  // A call goes before the statement that leaves the choice; anything after it would never run.
  const insertAt = endsWithReturn || lastCode.startsWith("jump ") ? lastDirect : stmtIndices[stmtIndices.length - 1] + 1;
  body.splice(insertAt, 0, `${leadingWs(body[direct[0]])}${keyword} ${newNorm}`);
}

function patchMenuBlock(
  origLines: string[],
  blockStartLine: number,
  indent: number,
  kind: Extract<BlockKind, { type: "menu" }>,
): string | null {
  if (origLines.length === 0) return null;
  const headerNoComment = stripInlineComment(origLines[0].trim()).trim();
  if (headerNoComment !== "menu:" && !(headerNoComment.startsWith("menu ") && headerNoComment.endsWith(":"))) {
    return null;
  }
  const reparsed = parseScript(origLines.join("\n"));
  const origMenu = reparsed[0];
  if (!origMenu || origMenu.kind.type !== "menu") return null;
  const origChoices = origMenu.kind.choices;

  const choicePad =
    origChoices.length > 0 && origLines[origChoices[0].start_line - 1] !== undefined
      ? leadingWs(origLines[origChoices[0].start_line - 1])
      : " ".repeat(indent + 4);
  let bodyPad = `${choicePad}    `;
  outer: for (const c of origChoices) {
    for (let k = c.start_line; k < Math.min(c.end_line, origLines.length); k++) {
      const kt = stripInlineComment(origLines[k].trim()).trim();
      if (kt && !kt.startsWith("#")) {
        bodyPad = leadingWs(origLines[k]);
        break outer;
      }
    }
  }

  const out: string[] = [];
  const preambleEnd = origChoices.length > 0 ? Math.min(origChoices[0].start_line - 1, origLines.length) : origLines.length;
  for (let i = 0; i < preambleEnd; i++) out.push(origLines[i]);

  const origEntries = origChoices.map((c, idx) => ({
    idx,
    absStart: blockStartLine + c.start_line - 1,
    orig: c,
  }));

  for (const ch of kind.choices) {
    const match = ch.start_line > 0 ? origEntries.find((e) => e.absStart === ch.start_line) : undefined;
    if (match) {
      const { idx: origIdx, orig } = match;
      const startRel = orig.start_line - 1;
      const endRel = orig.end_line - 1;
      const nextStartRel = origIdx + 1 < origChoices.length ? origChoices[origIdx + 1].start_line - 1 : origLines.length;
      const origHeader = origLines[startRel];
      if (ch.text === orig.text && (ch.condition ?? null) === (orig.condition ?? null)) {
        out.push(origHeader);
      } else {
        const patchedHeader = patchChoiceHeaderLine(origHeader, orig.condition, ch.text, ch.condition);
        if (patchedHeader !== null) {
          out.push(patchedHeader);
        } else {
          const hPad = leadingWs(origHeader);
          const hTrail = extractTrailingComment(origHeader);
          const cond = ch.condition?.trim() ? ` if ${ch.condition.trim()}` : "";
          out.push(`${hPad}"${escapeRenpyString(ch.text)}"${cond}:${hTrail}`);
        }
      }
      const body = origLines.slice(startRel + 1, endRel + 1);
      updateChoiceDirective(body, "call", orig.call_target, ch.call_target, bodyPad);
      updateChoiceDirective(body, "jump", orig.jump_target, ch.jump_target, bodyPad);
      const hasStmt = body.some((l) => {
        const kt = stripInlineComment(l.trim()).trim();
        return Boolean(kt && !kt.startsWith("#"));
      });
      if (!hasStmt) body.push(`${bodyPad}pass`);
      out.push(...body);
      out.push(...origLines.slice(endRel + 1, nextStartRel));
      continue;
    }

    const cond = ch.condition?.trim() ? ` if ${ch.condition.trim()}` : "";
    out.push(`${choicePad}"${escapeRenpyString(ch.text)}"${cond}:`);
    if (ch.call_target?.trim()) out.push(`${bodyPad}call ${ch.call_target.trim()}`);
    if (ch.jump_target?.trim()) out.push(`${bodyPad}jump ${ch.jump_target.trim()}`);
    else if (!ch.call_target?.trim()) out.push(`${bodyPad}pass`);
  }

  return out.join("\n");
}

function patchReplaceKind(origLines: string[], blockStartLine: number, indent: number, kind: BlockKind): string {
  assertValidKind(kind);
  if (origLines.length === 1) {
    const origLine = origLines[0];
    const trailing = extractTrailingComment(origLine);
    const code = trailing ? origLine.slice(0, origLine.length - trailing.length) : origLine;
    const pad = leadingWs(code);
    const codeTrimmed = code.trim();
    if (kind.type === "label" && codeTrimmed.startsWith("label ") && codeTrimmed.endsWith(":")) {
      const restTrim = codeTrimmed.slice(6).trimStart();
      const nameEnd = restTrim.search(/[(\s:]/);
      const suffix = nameEnd >= 0 && !kind.name.includes("(") ? restTrim.slice(nameEnd) : ":";
      return `${pad}label ${kind.name.trim()}${suffix}${trailing}`;
    }
    if (kind.type === "dialogue") {
      const orig = parseDialogue(codeTrimmed);
      if (orig && orig.text === kind.text) {
        const literal = quoteLiteral(kind.text, codeTrimmed.slice(codeTrimmed.search(/['"]/)));
        const formatted = formatBlock({ ...kind, text: "" }, indent);
        const at = formatted.indexOf('""');
        return `${formatted.slice(0, at)}${literal}${formatted.slice(at + 2)}${trailing}`;
      }
    }
    if (kind.type === "define_character") {
      const patched = patchDefineCharacterLine(origLine, kind.display_name, kind.color, kind.image_tag);
      if (patched !== null) return patched;
    }
    if (kind.type === "call") {
      const patched = patchCallLine(origLine, kind.target);
      if (patched !== null) return patched;
    }
    if (kind.type === "audio") {
      const patched = patchAudioLine(origLine, kind);
      if (patched !== null) return patched;
    }
    const formatted = formatBlock(kind, indent);
    if (!formatted.includes("\n") && trailing) return `${formatted}${trailing}`;
    return formatted;
  }
  if (kind.type === "menu") {
    const patched = patchMenuBlock(origLines, blockStartLine, indent, kind);
    if (patched !== null) return patched;
  }
  return formatBlock(kind, indent);
}

export type StatementKind = "none" | "label" | "story" | "choice" | "menu" | "other";

/** One logical statement: 0-based physical line range, joined across open quotes and brackets. */
export interface StatementLine {
  start: number;
  end: number;
  indent: number;
  code: string;
  /** What the statement opens; "none" for plain statements, "other" for python/screen/ATL-like blocks. */
  kind: StatementKind;
  /** Inside a python/screen/ATL-like block, where story statements are illegal. */
  inOther: boolean;
  /** Continues over a plain "..." quote, which is often just a quote still missing its end. */
  looseQuote: boolean;
  parent: StatementLine | null;
}

function scanLogicalLine(lines: string[], start: number): { end: number; code: string; looseQuote: boolean } {
  let quote: string | null = null;
  let depth = 0;
  let code = "";
  let looseQuote = false;
  for (let li = start; li < lines.length; li++) {
    const line = lines[li];
    let i = 0;
    let continued = false;
    while (i < line.length) {
      const ch = line[i];
      if (ch === "\\") {
        code += line.slice(i, i + 2);
        continued = i + 1 >= line.length;
        i += 2;
        continue;
      }
      if (quote) {
        if (line.startsWith(quote, i)) {
          code += quote;
          i += quote.length;
          quote = null;
          continue;
        }
      } else if (ch === "#") {
        break;
      } else if (ch === '"' || ch === "'") {
        quote = line.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
        code += quote;
        i += quote.length;
        continue;
      } else if (ch === "(" || ch === "[" || ch === "{") {
        depth += 1;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        depth = Math.max(0, depth - 1);
      }
      code += ch;
      i += 1;
    }
    if (!quote && depth === 0 && !continued) return { end: li, code: code.trim(), looseQuote };
    if (quote?.length === 1) looseQuote = true;
    code += " ";
  }
  // Never closed: a line still being typed must not swallow the rest of the file.
  return { end: start, code: stripInlineComment(lines[start].trim()).trim(), looseQuote: false };
}

function classifyStatement(code: string, parent: StatementLine | null, inOther: boolean): StatementKind {
  if (!code.endsWith(":")) return "none";
  if (inOther) return "other";
  if (code.startsWith("label ")) return "label";
  if (parent?.kind === "menu" && /^['"]/.test(code)) return "choice";
  if (/^menu\s*[:(]/.test(code) || code.startsWith("menu ")) return "menu";
  if (/^(if|elif|while|for)[\s(]/.test(code) || /^else\s*:$/.test(code)) return "story";
  if (/^init(\s+-?\d+)?\s*:$/.test(code)) return "story";
  if (/^translate\s+\S+\s+[^\s:]+\s*:$/.test(code) && !/\s(strings|python)\s*:$/.test(code)) return "story";
  return "other";
}

export function scanStatements(lines: string[]): StatementLine[] {
  const out: StatementLine[] = [];
  let i = 0;
  let last = null as StatementLine | null;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("#")) {
      i += 1;
      continue;
    }
    const { end, code, looseQuote } = scanLogicalLine(lines, i);
    const indent = leadingSpaces(lines[i]);
    let parent: StatementLine | null = last;
    while (parent && parent.indent >= indent) parent = parent.parent;
    const inOther = parent !== null && (parent.inOther || parent.kind === "other");
    last = { start: i, end, indent, code, kind: classifyStatement(code, parent, inOther), inOther, looseQuote, parent };
    out.push(last);
    i = end + 1;
  }
  return out;
}

export function isElseBranch(stmt: StatementLine | undefined): boolean {
  return stmt !== undefined && /^(elif[\s(]|else\s*:)/.test(stmt.code);
}

/** Last physical line (0-based) of a statement including everything nested below it. */
export function statementBlockEnd(stmts: StatementLine[], idx: number): number {
  let end = stmts[idx].end;
  for (let i = idx + 1; i < stmts.length && stmts[i].indent > stmts[idx].indent; i++) end = stmts[i].end;
  return end;
}

/** Removing a statement takes its continuation lines and nested body along; labels leave their body in place. */
function expandToBlock(stmts: StatementLine[], start: number, end: number): number {
  let out = end;
  stmts.forEach((s, i) => {
    if (s.start < start || s.start > end) return;
    if (!s.looseQuote) out = Math.max(out, s.end);
    if (s.kind !== "none" && s.kind !== "label") out = Math.max(out, statementBlockEnd(stmts, i));
  });
  return out;
}

/** 1-based line range that a delete or move of `startLine..endLine` really covers. */
export function expandedBlockRange(source: string, startLine: number, endLine: number): [number, number] {
  const { lines } = splitLinesPreserve(source);
  return [startLine, expandToBlock(scanStatements(lines), startLine - 1, endLine - 1) + 1];
}

/** Works out what taking `start..=end` (0-based) out leaves behind: extra body lines and a `pass` filler. */
function planRemoval(
  lines: string[],
  stmts: StatementLine[],
  start: number,
  end: number,
): { removeEnd: number; filler: string[] } {
  const removeEnd = expandToBlock(stmts, start, end);
  const removed = stmts.filter((s) => s.start >= start && s.start <= removeEnd);
  if (removed.length === 0) return { removeEnd, filler: [] };
  const before = stmts.filter((s) => s.start < start);
  const prev = before[before.length - 1];
  const next = stmts.find((s) => s.start > removeEnd);
  const first = removed[0];

  if (next && isElseBranch(next) && removed.some((s) => s.indent <= next.indent)) {
    let owner = before.length - 1;
    while (owner >= 0 && before[owner].indent > next.indent) owner -= 1;
    if (owner < 0 || before[owner].indent !== next.indent || !/^(if|elif)[\s(]/.test(before[owner].code)) {
      throw new Error("뒤에 이어지는 elif/else가 짝을 잃으므로 이 블록만 삭제하거나 옮길 수 없습니다. elif/else부터 정리하세요.");
    }
  }
  if (next?.parent && removed.includes(next.parent)) {
    // Only a label leaves its body behind; an earlier label may adopt it.
    const label = next.parent;
    const owner = before.filter((s) => s.indent <= label.indent).pop();
    if (owner?.kind !== "label") {
      throw new Error("이 라벨을 삭제하거나 옮기면 아래 문장이 라벨 밖에 남습니다. 문장부터 정리하세요.");
    }
  }
  const menu = first.kind === "choice" ? first.parent : null;
  if (menu && !stmts.some((s) => s.kind === "choice" && s.parent === menu && !removed.includes(s))) {
    throw new Error("메뉴에는 선택지가 최소 1개 필요합니다. 메뉴를 없애려면 메뉴 블록을 삭제하세요.");
  }
  const emptied =
    prev !== undefined &&
    prev.kind !== "none" &&
    prev.kind !== "menu" &&
    first.indent > prev.indent &&
    (!next || next.indent <= prev.indent);
  return { removeEnd, filler: emptied ? [`${leadingWs(lines[first.start])}pass`] : [] };
}

/** A position inside a multi-line statement moves to its end. `pos` counts lines before the insert point. */
function afterWholeStatement(stmts: StatementLine[], pos: number): number {
  const inside = stmts.find((s) => s.start < pos && pos <= s.end);
  return inside ? inside.end + 1 : pos;
}

/** Indent that keeps the script valid for a statement placed after line `pos`, closest to the one asked for. */
function resolveTargetIndent(
  stmts: StatementLine[],
  pos: number,
  moved: { indent: number; kind: StatementKind; inOther: boolean },
): number {
  let prevIdx = stmts.length - 1;
  while (prevIdx >= 0 && stmts[prevIdx].start >= pos) prevIdx -= 1;
  const prev = prevIdx >= 0 ? stmts[prevIdx] : null;
  const next: StatementLine | undefined = stmts[prevIdx + 1];

  if (moved.kind === "label") {
    // A label may split a label body, but not an if/menu/python block.
    if (next && next.indent > moved.indent && (isElseBranch(next) || (next.parent && next.parent.kind !== "label"))) {
      throw new Error("라벨은 if·선택지 같은 블록 안에 넣을 수 없습니다. 블록 밖의 줄을 선택하세요.");
    }
    return moved.indent;
  }

  const isLegal = (parent: StatementLine | null) => {
    if (moved.inOther) return parent !== null && (parent.kind === "other" || parent.inOther);
    if (parent && (parent.kind === "other" || parent.inOther)) return false;
    return (parent?.kind === "menu") === (moved.kind === "choice");
  };
  const candidates: number[] = [];
  if (!prev) {
    if (isLegal(null)) candidates.push(0);
  } else {
    const hasBody = next !== undefined && next.indent > prev.indent;
    if (prev.kind !== "none" && isLegal(prev)) candidates.push(hasBody ? next.indent : prev.indent + 4);
    if (prev.kind === "none" || (prev.kind === "label" && !hasBody)) {
      const floor = Math.min(prev.indent, next ? next.indent + (isElseBranch(next) ? 1 : 0) : 0);
      for (let s: StatementLine | null = prev; s && s.indent >= floor; s = s.parent) {
        if (isLegal(s.parent)) candidates.push(s.indent);
      }
    }
  }
  if (candidates.length === 0) {
    throw new Error("이 위치에는 넣을 수 없습니다. 메뉴의 선택지 사이나 python·screen·애니메이션 블록 안이 아닌 줄을 선택하세요.");
  }
  if (candidates.includes(moved.indent)) return moved.indent;
  const lower = candidates.filter((c) => c < moved.indent);
  return lower.length > 0 ? Math.max(...lower) : Math.min(...candidates);
}

function shiftIndent(line: string, delta: number): string {
  if (delta === 0 || !line.trim()) return line;
  return " ".repeat(Math.max(0, leadingSpaces(line) + delta)) + line.trimStart();
}

/** End (0-based) of the row the block list shows at or after line `from`: menus and python/screen blocks are one row. */
function nextRowEnd(lines: string[], stmts: StatementLine[], from: number): number | null {
  let row = from;
  while (row < lines.length && !lines[row].trim()) row += 1;
  if (row >= lines.length) return null;
  const idx = stmts.findIndex((s) => s.start === row);
  if (idx < 0) return row;
  const s = stmts[idx];
  const grouped = s.kind === "menu" || (s.kind === "other" && /^(python|init|screen|transform|style)\b/.test(s.code));
  return grouped ? statementBlockEnd(stmts, idx) : row;
}

/** Null when the move changes nothing. `movedStart` is the 1-based line where the block ends up. */
function planMove(
  lines: string[],
  srcStart: number,
  srcEnd: number,
  targetAfterLine: number,
): { lines: string[]; movedStart: number } | null {
  if (srcStart < 1 || srcEnd < srcStart || srcEnd > lines.length) {
    throw new Error(`Invalid move source range ${srcStart}..=${srcEnd}`);
  }
  let target = Math.min(Math.max(0, targetAfterLine), lines.length);
  if (target >= srcStart - 1 && target <= srcEnd) return null;
  const stmts = scanStatements(lines);
  const start = srcStart - 1;
  const removeEnd = expandToBlock(stmts, start, srcEnd - 1);
  if (target >= srcStart && target <= removeEnd + 1) {
    // One row down from a header is its own body: carry the whole block past the next row instead.
    const after = nextRowEnd(lines, stmts, removeEnd + 1);
    if (after === null || target - 1 !== nextRowEnd(lines, stmts, srcEnd)) return null;
    target = after + 1;
  }
  const moved = stmts.filter((s) => s.start >= start && s.start <= removeEnd);
  const rest = stmts.filter((s) => !moved.includes(s));
  if (moved.length > 0) target = afterWholeStatement(rest, target);
  const block = lines.slice(start, removeEnd + 1);
  let shifted = block;
  let filler: string[] = [];
  // Passing only comments or blank lines leaves the structure as it is.
  const crossed = rest.some((s) => (target <= s.start && s.start < start) || (removeEnd < s.start && s.start < target));
  if (moved.length > 0 && crossed) {
    ({ filler } = planRemoval(lines, stmts, start, srcEnd - 1));
    if (isElseBranch(moved[0])) throw new Error("elif/else는 짝이 되는 if와 떨어질 수 없어 따로 옮길 수 없습니다.");
    const delta = resolveTargetIndent(rest, target, moved[0]) - moved[0].indent;
    shifted = block.map((line) => shiftIndent(line, delta));
  }
  const kept = [...lines.slice(0, start), ...filler, ...lines.slice(removeEnd + 1)];
  const insertPos = target > removeEnd ? target - block.length + filler.length : target;
  kept.splice(insertPos, 0, ...shifted);
  return { lines: kept, movedStart: insertPos + 1 };
}

/** 1-based line where a moved block starts afterwards; the caret should follow it there. */
export function moveResultLine(source: string, srcStart: number, srcEnd: number, targetAfterLine: number): number {
  return planMove(splitLinesPreserve(source).lines, srcStart, srcEnd, targetAfterLine)?.movedStart ?? srcStart;
}

export function applyEditPatch(source: string, patch: BlockEditPatch): string {
  const { lines, newline, endsWithNewline } = splitLinesPreserve(source);
  if (patch.op === "replace" || patch.op === "replace_kind") {
    if (patch.start_line < 1 || patch.end_line < patch.start_line || patch.end_line > lines.length) {
      throw new Error(`Invalid line range ${patch.start_line}..=${patch.end_line} for file with ${lines.length} lines`);
    }
    const repl =
      patch.op === "replace"
        ? patch.replacement
        : patchReplaceKind(lines.slice(patch.start_line - 1, patch.end_line), patch.start_line, patch.indent, patch.kind);
    const replLines = splitPatchLines(repl);
    lines.splice(patch.start_line - 1, patch.end_line - patch.start_line + 1, ...replLines);
    return joinLines(lines, newline, endsWithNewline);
  }
  if (patch.op === "insert_after" || patch.op === "insert_kind_after") {
    let pos = Math.min(Math.max(0, patch.after_line), lines.length);
    let text: string;
    if (patch.op === "insert_after") {
      text = patch.text;
    } else {
      assertValidKind(patch.kind);
      const stmts = scanStatements(lines);
      pos = afterWholeStatement(stmts, pos);
      const moved = { indent: patch.indent, kind: patch.kind.type === "label" ? "label" : "none", inOther: false } as const;
      text = formatBlock(patch.kind, resolveTargetIndent(stmts, pos, moved));
    }
    const add = splitPatchLines(text);
    lines.splice(pos, 0, ...add);
    return joinLines(lines, newline, endsWithNewline || lines.length > 0);
  }
  if (patch.op === "delete") {
    if (patch.start_line < 1 || patch.end_line < patch.start_line || patch.end_line > lines.length) {
      throw new Error(`Invalid delete range ${patch.start_line}..=${patch.end_line} for file with ${lines.length} lines`);
    }
    const { removeEnd, filler } = planRemoval(lines, scanStatements(lines), patch.start_line - 1, patch.end_line - 1);
    lines.splice(patch.start_line - 1, removeEnd - patch.start_line + 2, ...filler);
    return joinLines(lines, newline, endsWithNewline);
  }
  const plan = planMove(lines, patch.src_start, patch.src_end, patch.target_after_line);
  return plan ? joinLines(plan.lines, newline, endsWithNewline) : source;
}

export function resolveImageAsset(images: ImageAsset[], spec: string): ImageAsset | null {
  if (spec.startsWith("expression ")) {
    const value = parseQuotedString(spec.slice(11).trim());
    if (value) return images.find(image => image.rel_path === value.value) ?? null;
  }
  const norm = normalizeSpec(spec);
  if (!norm) return null;
  const exact =
    images.find((i) => i.explicit_def && i.spec === norm) ??
    images.find((i) => !i.is_gui && i.spec === norm) ??
    images.find((i) => i.spec === norm);
  if (exact) return exact;
  const tokens = norm.split(/\s+/);
  const tag = tokens[0];
  // gui/ files only count when a script names them: "gui/button/idle.png" is not the image `idle`.
  const named = images.filter((i) => i.tag === tag && (!i.is_gui || i.explicit_def));
  const hasAttrs = (i: ImageAsset) => tokens.slice(1).every((t) => i.attrs.includes(t));
  return (
    named.find((i) => !i.is_gui && hasAttrs(i)) ??
    named.find(hasAttrs) ??
    named.find((i) => !i.is_gui) ??
    named[0] ??
    null
  );
}

function inferPosition(raw: string | null): string {
  if (!raw) return "center";
  const lower = raw.toLowerCase();
  if (lower.includes("left")) return "left";
  if (lower.includes("right")) return "right";
  if (lower.includes("truecenter")) return "truecenter";
  return "center";
}

function applySpeakerHighlight(
  index: ProjectIndex,
  state: SceneState,
  speaker: string | null | undefined,
  attrs: string[],
) {
  if (speaker === "extend") return;
  state.characters.forEach((c) => {
    c.speaking = false;
  });
  state.speaker_var = speaker ?? null;
  if (speaker) {
    const def = index.characters.find((c) => c.var_name === speaker);
    state.speaker_name = def?.display_name ?? speaker;
    state.speaker_color = def?.color ?? null;
    const tag = def?.image_tag?.trim()
      ? normalizeSpec(def.image_tag)
      : def?.display_name?.trim()
        ? normalizeSpec(def.display_name)
        : null;
    if (tag) {
      const st = state.characters.find((c) => c.tag === tag);
      if (st) {
        st.speaking = true;
        if (attrs.length > 0) {
          const spec = `${tag} ${attrs.join(" ")}`;
          const img = resolveImageAsset(index.images, spec);
          if (img) {
            st.spec = spec;
            st.attrs = [...attrs];
            st.image_path = img.abs_path;
            st.image_rel_path = img.rel_path;
          }
        }
      }
    }
  } else {
    state.speaker_name = null;
    state.speaker_color = null;
  }
}

export function evaluateSceneState(index: ProjectIndex, source: string, cursorLine: number): SceneState {
  const blocks = parseScript(source);
  const state: SceneState = {
    cursor_line: cursorLine,
    active_label: null,
    background_spec: null,
    background_path: null,
    background_rel_path: null,
    background_line: null,
    characters: [],
    speaker_var: null,
    speaker_name: null,
    speaker_color: null,
    dialogue_text: null,
    transition: null,
    bgm_file: null,
    bgm_line: null,
    last_sfx: null,
    active_menu_choices: [],
  };

  let startIdx = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].start_line > cursorLine) break;
    if (blocks[i].kind.type === "label") startIdx = i;
  }

  for (let i = 0; i < startIdx; i++) {
    const b = blocks[i];
    const k = b.kind;
    if (k.type === "audio" && k.channel === "music") {
      if (k.action === "stop") {
        state.bgm_file = null;
        state.bgm_line = null;
      } else if (k.file) {
        state.bgm_file = k.file;
        state.bgm_line = b.start_line;
      }
    } else if (k.type === "scene") {
      state.background_spec = k.image_spec;
      state.background_line = b.start_line;
      const norm = normalizeSpec(k.image_spec);
      const img = norm === "black" || norm === "white" ? null : resolveImageAsset(index.images, k.image_spec);
      state.background_path = img?.abs_path ?? null;
      state.background_rel_path = img?.rel_path ?? null;
    }
  }

  for (let i = startIdx; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.start_line > cursorLine) break;
    const k = b.kind;
    if (k.type === "label") {
      state.active_label = k.name;
    } else if (k.type === "scene") {
      state.characters = [];
      state.dialogue_text = null;
      state.speaker_var = null;
      state.speaker_name = null;
      state.speaker_color = null;
      state.active_menu_choices = [];
      state.background_spec = k.image_spec;
      state.background_line = b.start_line;
      const norm = normalizeSpec(k.image_spec);
      const img = norm === "black" || norm === "white" ? null : resolveImageAsset(index.images, k.image_spec);
      state.background_path = img?.abs_path ?? null;
      state.background_rel_path = img?.rel_path ?? null;
      if (b.start_line <= cursorLine && cursorLine <= b.end_line) state.transition = k.transition;
    } else if (k.type === "show") {
      const norm = normalizeSpec(k.image_spec);
      const tokens = norm.split(/\s+/);
      const img = resolveImageAsset(index.images, k.image_spec);
      const isExpr = k.image_spec.startsWith("expression ");
      const tag = isExpr ? img?.tag || img?.rel_path || norm : (tokens[0] ?? "");
      const attrs = isExpr ? (img?.attrs ? [...img.attrs] : []) : tokens.slice(1);
      const existing = state.characters.find((c) => c.tag === tag);
      if (existing) {
        existing.spec = k.image_spec;
        existing.attrs = attrs;
        if (k.position) existing.position = inferPosition(k.position);
        existing.image_path = img?.abs_path ?? null;
        existing.image_rel_path = img?.rel_path ?? null;
        existing.source_line = b.start_line;
      } else if (tag) {
        const sc: StageCharacter = {
          tag,
          spec: k.image_spec,
          attrs,
          position: inferPosition(k.position),
          image_path: img?.abs_path ?? null,
          image_rel_path: img?.rel_path ?? null,
          speaking: false,
          source_line: b.start_line,
        };
        state.characters.push(sc);
      }
      if (b.start_line <= cursorLine && cursorLine <= b.end_line) state.transition = k.transition;
    } else if (k.type === "hide") {
      const tag = normalizeSpec(k.tag).split(/\s+/)[0] ?? "";
      state.characters = state.characters.filter((c) => c.tag !== tag);
      if (b.start_line <= cursorLine && cursorLine <= b.end_line) state.transition = k.transition;
    } else if (k.type === "transition") {
      if (b.start_line === cursorLine) state.transition = k.effect;
    } else if (k.type === "audio") {
      if (k.channel === "music") {
        if (k.action === "stop") {
          state.bgm_file = null;
          state.bgm_line = null;
        } else if (k.file) {
          state.bgm_file = k.file;
          state.bgm_line = b.start_line;
        }
      } else if (k.channel === "sound" && b.start_line === cursorLine) {
        state.last_sfx = k.file;
      }
    } else if (k.type === "dialogue") {
      state.active_menu_choices = [];
      state.dialogue_text = k.text;
      if (b.start_line === cursorLine) state.transition = k.transition;
      applySpeakerHighlight(index, state, k.speaker, k.attrs);
    } else if (k.type === "menu") {
      if (cursorLine >= b.start_line && cursorLine <= b.end_line) {
        if (k.caption) {
          state.dialogue_text = k.caption;
          applySpeakerHighlight(index, state, k.caption_speaker, []);
        }
        state.active_menu_choices = k.choices.map((c) => ({
          text: c.text,
          condition: c.condition,
          start_line: c.start_line,
          jump_target: c.jump_target,
          call_target: c.call_target,
        }));
      } else {
        state.active_menu_choices = [];
      }
    }
  }

  return state;
}

function normalizeFlowTarget(raw: string): string | null {
  const t = raw.trim();
  if (!t || t.startsWith("expression ")) return null;
  const head = t.split(/\s+/)[0] ?? "";
  const cleaned = head.split("(")[0].trim();
  return cleaned || null;
}

/** Every jump/call target in a choice body, nested if/menu blocks included. */
function collectBranchTargets(bodyLines: string[]): string[] {
  const out: string[] = [];
  for (const line of bodyLines) {
    const code = stripInlineComment(line.trim()).trim();
    const raw = code.startsWith("jump ") ? code.slice(5) : code.startsWith("call ") ? extractCallTarget(code.slice(5)) : null;
    const target = raw ? normalizeFlowTarget(raw) : null;
    if (target && !out.includes(target)) out.push(target);
  }
  return out;
}

function cleanFlowPreviewText(raw: string, maxChars = 240): string {
  const normalized = raw.replace(/\{[^}]*\}/g, "").replace(/\s+/g, " ").trim();
  const chars = Array.from(normalized);
  if (chars.length > maxChars) {
    return `${chars.slice(0, maxChars).join("").trimEnd()}…`;
  }
  return normalized;
}

export function buildFlowGraphFromFiles(files: Record<string, string>): FlowGraph {
  const nodes: FlowNode[] = [];
  const labelToId = new Map<string, string>();
  const usedNodeIds = new Set<string>();
  const lastDialogue = new Map<number, string>();
  const pending: { src: string; target: string; kind: string; label: string | null; file: string; line: number }[] = [];
  const endingEdges: { src: string; endId: string; line: number }[] = [];
  const endingIds = new Set<string>();

  for (const [relPath, content] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    if (relPath.startsWith("tl/")) continue;
    const blocks = parseScript(content);
    let currentIdx: number | null = null;
    for (const b of blocks) {
      const k = b.kind;
      if (k.type === "label") {
        const baseId = `label:${k.name}`;
        let id = baseId;
        if (usedNodeIds.has(id)) {
          id = `label:${k.name}@${relPath}:L${b.start_line}`;
        }
        usedNodeIds.add(id);
        if (!labelToId.has(k.name)) labelToId.set(k.name, id);
        currentIdx = nodes.length;
        nodes.push({
          id,
          label_name: k.name,
          file: relPath,
          line: b.start_line,
          dialogue_count: 0,
          preview_text: "",
          has_menu: false,
          is_entry: k.name === "start",
          missing: false,
          is_ending: false,
        });
      } else if (k.type === "dialogue" && currentIdx !== null) {
        nodes[currentIdx].dialogue_count += 1;
        const cleaned = cleanFlowPreviewText(k.text);
        if (cleaned) {
          if (!nodes[currentIdx].preview_text) {
            nodes[currentIdx].preview_text = cleaned;
          }
          lastDialogue.set(currentIdx, cleaned);
        }
      } else if (k.type === "jump" && currentIdx !== null) {
        const t = normalizeFlowTarget(k.target);
        if (t) pending.push({ src: nodes[currentIdx].id, target: t, kind: "jump", label: null, file: relPath, line: b.start_line });
      } else if (k.type === "call" && currentIdx !== null) {
        const t = normalizeFlowTarget(k.target);
        if (t) pending.push({ src: nodes[currentIdx].id, target: t, kind: "call", label: null, file: relPath, line: b.start_line });
      } else if (k.type === "return" && currentIdx !== null) {
        const endId = `end:${relPath}:${nodes[currentIdx].label_name}:L${b.start_line}`;
        if (!endingIds.has(endId)) {
          endingIds.add(endId);
          const srcId = nodes[currentIdx].id;
          nodes.push({
            id: endId,
            label_name: "END",
            file: relPath,
            line: b.start_line,
            dialogue_count: 0,
            preview_text: lastDialogue.get(currentIdx) ?? "분기 종료 (return)",
            has_menu: false,
            is_entry: false,
            missing: false,
            is_ending: true,
          });
          endingEdges.push({ src: srcId, endId, line: b.start_line });
        }
      } else if (k.type === "menu" && currentIdx !== null) {
        nodes[currentIdx].has_menu = true;
        for (const ch of k.choices) {
          const bodyLines = b.raw_text.split("\n").slice(ch.start_line - b.start_line + 1, ch.end_line - b.start_line + 1);
          for (const target of collectBranchTargets(bodyLines)) {
            pending.push({ src: nodes[currentIdx].id, target, kind: "menu", label: ch.text, file: relPath, line: ch.start_line });
          }
        }
      }
    }
  }

  const edges: FlowEdge[] = [];
  const warnings: GraphWarning[] = [];
  const missingSet = new Set<string>();
  const incoming = new Set<string>();

  pending.forEach((p, idx) => {
    const tid = labelToId.get(p.target);
    if (tid) {
      incoming.add(tid);
      edges.push({ id: `e:${idx}`, source: p.src, target: tid, kind: p.kind, label: p.label, line: p.line, broken: false });
    } else {
      const mid = `missing:${p.target}`;
      if (!missingSet.has(mid)) {
        missingSet.add(mid);
        nodes.push({
          id: mid,
          label_name: p.target,
          file: p.file,
          line: p.line,
          dialogue_count: 0,
          preview_text: "정의되지 않은 라벨",
          has_menu: false,
          is_entry: false,
          missing: true,
          is_ending: false,
        });
      }
      warnings.push({ kind: "broken_jump", message: `정의되지 않은 라벨 '${p.target}'로 이동합니다.`, file: p.file, line: p.line });
      edges.push({ id: `e:${idx}`, source: p.src, target: mid, kind: p.kind, label: p.label, line: p.line, broken: true });
    }
  });

  endingEdges.forEach((p, idx) => {
    incoming.add(p.endId);
    edges.push({ id: `e:end:${idx}`, source: p.src, target: p.endId, kind: "return", label: null, line: p.line, broken: false });
  });

  for (const n of nodes) {
    if (n.missing || n.is_ending || n.is_entry || n.label_name === "splashscreen" || n.label_name === "after_load") continue;
    if (!incoming.has(n.id)) {
      warnings.push({ kind: "orphan_label", message: `어디서도 연결되지 않은 라벨 '${n.label_name}'입니다.`, file: n.file, line: n.line });
    }
  }

  return { nodes, edges, warnings };
}

export function extractCharactersFromFiles(files: Record<string, string>): CharacterDef[] {
  const out: CharacterDef[] = [];
  for (const [relPath, content] of Object.entries(files)) {
    if (relPath.startsWith("tl/")) continue;
    for (const b of parseScript(content)) {
      if (b.kind.type === "define_character") {
        out.push({
          var_name: b.kind.var_name,
          display_name: b.kind.display_name,
          color: b.kind.color,
          image_tag: b.kind.image_tag,
          file: relPath,
          line: b.start_line,
        });
      }
    }
  }
  return out;
}
