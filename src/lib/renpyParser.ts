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

function leadingSpaces(line: string): number {
  let c = 0;
  for (const ch of line) {
    if (ch === " ") c += 1;
    else if (ch === "\t") c += 4;
    else break;
  }
  return c;
}

function splitLinesPreserve(source: string): { lines: string[]; newline: string; endsWithNewline: boolean } {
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

function parseQuotedString(s: string): { value: string; consumed: number } | null {
  if (!s || (s[0] !== '"' && s[0] !== "'")) return null;
  const quote = s[0];
  let out = "";
  let escaped = false;
  for (let i = 1; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      if (ch === "n") out += "\n";
      else if (ch === "t") out += "\t";
      else if (ch === "r") out += "\r";
      else if (ch === '"' || ch === "'" || ch === "\\") out += ch;
      else out += "\\" + ch;
      escaped = false;
    } else if (ch === "\\") {
      escaped = true;
    } else if (ch === quote) {
      return { value: out, consumed: i + 1 };
    } else {
      out += ch;
    }
  }
  return null;
}

export function escapeRenpyString(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}

function stripInlineComment(s: string): string {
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
  const m = args.match(new RegExp(`\\b${key}\\s*=\\s*(['"])((?:\\\\.|[^\\\\])*?)\\1`));
  if (!m) return null;
  const parsed = parseQuotedString(m[1] + m[2] + m[1]);
  return parsed ? parsed.value : m[2];
}

export function normalizeSpec(s: string): string {
  return s.trim().normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

export function deriveImageSpec(relPath: string): { spec: string; tag: string; attrs: string[] } {
  const stripped = relPath.slice(0, 7).toLowerCase() === "images/" ? relPath.slice(7) : relPath;
  const dot = stripped.lastIndexOf(".");
  const noExt = dot >= 0 ? stripped.slice(0, dot) : stripped;
  const parts = noExt.normalize("NFC").toLowerCase().replace(/[/_-]+/g, " ").split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { spec: "image", tag: "image", attrs: [] };
  return { spec: parts.join(" "), tag: parts[0], attrs: parts.slice(1) };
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
              let m = j + 1;
              while (m <= end) {
                const mt = stripInlineComment(lines[m].trim()).trim();
                if (mt && !mt.startsWith("#")) {
                  if (leadingSpaces(lines[m]) <= jInd) break;
                  if (mt.startsWith("jump ") && !jumpTarget) jumpTarget = mt.slice(5).trim();
                  else if (mt.startsWith("call ") && !callTarget) {
                    callTarget = extractCallTarget(mt.slice(5));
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

export function formatBlock(kind: BlockKind, indent: number): string {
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
      return `${pad}label ${kind.name}:`;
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
  return (
    (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
    (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
  );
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
  if (targetTrim.includes("(") && suffix.startsWith("(")) {
    const closeIdx = findMatchingParen(suffix, 0);
    if (closeIdx >= 0) suffix = suffix.slice(closeIdx + 1);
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
    outTokens.push(`"${escapeRenpyString(kind.file ?? "")}"`);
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
    return `${hPad}"${escapeRenpyString(newText)}"${afterQuote}${hTrail}`;
  }
  const trimmedAfter = afterQuote.trimStart();
  const wsLen = afterQuote.length - trimmedAfter.length;
  let argsPrefix = "";
  if (trimmedAfter.startsWith("(")) {
    const closeIdx = findMatchingParen(trimmedAfter, 0);
    if (closeIdx >= 0) argsPrefix = afterQuote.slice(0, wsLen + closeIdx + 1);
  }
  const condPart = newNorm ? ` if ${newNorm}` : "";
  return `${hPad}"${escapeRenpyString(newText)}"${argsPrefix}${condPart}:${hTrail}`;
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
  if (!displayName) outArgs.push("None");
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
        if (colorNorm) outArgs.push(`color="${escapeRenpyString(colorNorm)}"`);
        else if (!isQuotedLiteral(kw[1])) outArgs.push(trimmed);
        continue;
      }
      if (kw[0] === "image") {
        imgSeen = true;
        if (imgNorm) outArgs.push(`image="${escapeRenpyString(imgNorm)}"`);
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
  const matchIdx = body.findIndex((line) => {
    const kt = stripInlineComment(line.trim()).trim();
    if (!kt.startsWith(prefix)) return false;
    if (keyword === "call" && (kt.startsWith("call screen ") || kt.startsWith("call expression "))) return false;
    return true;
  });
  if (matchIdx >= 0) {
    if (newNorm) {
      if (keyword === "call") {
        const patched = patchCallLine(body[matchIdx], newNorm);
        if (patched !== null) {
          body[matchIdx] = patched;
          return;
        }
      }
      const lPad = leadingWs(body[matchIdx]);
      const lTrail = extractTrailingComment(body[matchIdx]);
      body[matchIdx] = `${lPad}${keyword} ${newNorm}${lTrail}`;
    } else {
      body.splice(matchIdx, 1);
    }
  } else if (newNorm) {
    const stmtIndices: number[] = [];
    for (let i = 0; i < body.length; i++) {
      const kt = stripInlineComment(body[i].trim()).trim();
      if (kt && !kt.startsWith("#")) stmtIndices.push(i);
    }
    if (stmtIndices.length === 1) {
      const onlyIdx = stmtIndices[0];
      if (stripInlineComment(body[onlyIdx].trim()).trim() === "pass") {
        const lPad = leadingWs(body[onlyIdx]);
        const lTrail = extractTrailingComment(body[onlyIdx]);
        body[onlyIdx] = `${lPad}${keyword} ${newNorm}${lTrail}`;
        return;
      }
    }
    if (stmtIndices.length > 0) {
      const lastIdx = stmtIndices[stmtIndices.length - 1];
      body.splice(lastIdx + 1, 0, `${leadingWs(body[lastIdx])}${keyword} ${newNorm}`);
    } else {
      body.push(`${bodyPad}${keyword} ${newNorm}`);
    }
  }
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
  if (origLines.length === 1) {
    const origLine = origLines[0];
    const trailing = extractTrailingComment(origLine);
    const code = trailing ? origLine.slice(0, origLine.length - trailing.length) : origLine;
    const pad = leadingWs(code);
    const codeTrimmed = code.trim();
    if (kind.type === "label" && codeTrimmed.startsWith("label ") && codeTrimmed.endsWith(":")) {
      const restTrim = codeTrimmed.slice(6).trimStart();
      const nameEnd = restTrim.search(/[(\s:]/);
      const suffix = nameEnd >= 0 ? restTrim.slice(nameEnd) : ":";
      return `${pad}label ${kind.name}${suffix}${trailing}`;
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
    const text = patch.op === "insert_after" ? patch.text : formatBlock(patch.kind, patch.indent);
    const add = splitPatchLines(text);
    const pos = Math.min(Math.max(0, patch.after_line), lines.length);
    lines.splice(pos, 0, ...add);
    return joinLines(lines, newline, endsWithNewline || lines.length > 0);
  }
  if (patch.op === "delete") {
    if (patch.start_line < 1 || patch.end_line < patch.start_line || patch.end_line > lines.length) {
      throw new Error(`Invalid delete range ${patch.start_line}..=${patch.end_line} for file with ${lines.length} lines`);
    }
    lines.splice(patch.start_line - 1, patch.end_line - patch.start_line + 1);
    return joinLines(lines, newline, endsWithNewline);
  }
  if (patch.src_start < 1 || patch.src_end < patch.src_start || patch.src_end > lines.length) {
    throw new Error(`Invalid move source range ${patch.src_start}..=${patch.src_end}`);
  }
  if (patch.target_after_line >= patch.src_start && patch.target_after_line < patch.src_end) {
    return source;
  }
  const removed = lines.splice(patch.src_start - 1, patch.src_end - patch.src_start + 1);
  const insertPos = Math.min(
    Math.max(0, patch.target_after_line >= patch.src_end ? patch.target_after_line - removed.length : patch.target_after_line),
    lines.length,
  );
  lines.splice(insertPos, 0, ...removed);
  return joinLines(lines, newline, endsWithNewline);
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
  return (
    images.find((i) => !i.is_gui && i.tag === tag && tokens.slice(1).every((t) => i.attrs.includes(t))) ??
    images.find((i) => i.tag === tag && tokens.slice(1).every((t) => i.attrs.includes(t))) ??
    images.find((i) => !i.is_gui && i.tag === tag) ??
    images.find((i) => i.tag === tag) ??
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
          const callT = ch.call_target ? normalizeFlowTarget(ch.call_target) : null;
          if (callT) {
            pending.push({ src: nodes[currentIdx].id, target: callT, kind: "menu", label: ch.text, file: relPath, line: ch.start_line });
          }
          const jumpT = ch.jump_target ? normalizeFlowTarget(ch.jump_target) : null;
          if (jumpT) {
            pending.push({ src: nodes[currentIdx].id, target: jumpT, kind: "menu", label: ch.text, file: relPath, line: ch.start_line });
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
