import type { NewProjectOptions, ProjectBuildConfig } from "./types";

export type ScriptTemplateId = "label" | "characters" | "empty";
export type TranslationTemplateId = "strings" | "dialogue" | "empty";

const FORBIDDEN_WINDOWS_CHARS = /[<>:"|?*\x00-\x1f]/;

/** Windows device names (CON, NUL, COM1, ...) are reserved regardless of case or extension. */
export function isWindowsReservedName(segment: string): boolean {
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(segment.split(".")[0].trim());
}

export function sanitizeScriptRelPath(raw: string): { ok: true; relPath: string } | { ok: false; error: string } {
  const normalized = raw.trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/^\.\//, "");
  if (!normalized) return { ok: false, error: "파일 이름을 입력하세요." };

  const rawParts = normalized.split("/").filter((s) => s.length > 0 && s !== ".");
  if (rawParts.length === 0) return { ok: false, error: "올바른 파일 이름을 입력하세요." };

  const cleanParts: string[] = [];
  for (const seg of rawParts) {
    if (seg === "..") {
      return { ok: false, error: "상위 폴더(..) 경로는 허용되지 않습니다." };
    }
    if (FORBIDDEN_WINDOWS_CHARS.test(seg)) {
      return { ok: false, error: "파일명에 < > : \" | ? * 문자를 사용할 수 없습니다." };
    }
    const stripped = seg.replace(/[ .]+$/, "");
    if (!stripped) {
      return { ok: false, error: "올바르지 않은 경로 세그먼트입니다." };
    }
    if (isWindowsReservedName(stripped)) {
      return { ok: false, error: `Windows 예약 이름은 사용할 수 없습니다: ${stripped}` };
    }
    cleanParts.push(stripped);
  }

  let joined = cleanParts.join("/");
  if (!joined.toLowerCase().endsWith(".rpy")) {
    joined += ".rpy";
  }
  return { ok: true, relPath: joined };
}

export function buildTranslationRelPath(
  lang: string,
  filename: string,
): { ok: true; relPath: string } | { ok: false; error: string } {
  const cleanLang = lang.trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(cleanLang)) {
    return { ok: false, error: "언어 코드는 영문/숫자/_/- 만 사용할 수 있습니다 (예: korean)." };
  }
  const cleanFile = sanitizeScriptRelPath(filename.trim().replace(/^tl\/[^/]+\//i, ""));
  if (!cleanFile.ok) return cleanFile;
  return { ok: true, relPath: `tl/${cleanLang}/${cleanFile.relPath}` };
}

function stemToLabel(relPath: string): string {
  const base = relPath.split("/").pop()?.replace(/\.rpy$/i, "") ?? "scene";
  // Ren'Py names allow Unicode letters, so Korean file names keep distinct labels.
  const slug = base
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_]+/gu, "_")
    .replace(/[\u{10000}-\u{10ffff}]/gu, "_")
    .replace(/^_+|_+$/g, "");
  if (!slug || /^\P{L}/u.test(slug)) return `scene_${slug || "new"}`;
  return slug;
}

function uniqueLabel(base: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  let label = base;
  for (let i = 2; taken.has(label); i += 1) label = `${base}_${i}`;
  return label;
}

/** `existingLabels`: labels already defined in the project; the new label never repeats one of them. */
export function buildScriptTemplate(
  relPath: string,
  template: ScriptTemplateId,
  existingLabels: Iterable<string> = [],
): string {
  const lbl = uniqueLabel(stemToLabel(relPath), existingLabels);
  if (template === "empty") {
    return `# ${relPath}\n`;
  }
  if (template === "characters") {
    return `# ${relPath} — 캐릭터 정의\n\ndefine new_char = Character(_("New Character"), color="#c8e6ff", image="sylvie")\n`;
  }
  return `# ${relPath}\n\nlabel ${lbl}:\n    scene black with fade\n    "새 장면 대사를 입력하세요."\n    return\n`;
}

function unescapeStringLiteral(inner: string): string {
  const simple: Record<string, string> = { n: "\n", r: "\r", t: "\t", '"': '"', "'": "'", "\\": "\\" };
  return inner.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\s\S]))/g, (all, x, u, ch) => {
    if (x ?? u) return String.fromCharCode(parseInt(x ?? u, 16));
    return simple[ch] ?? all;
  });
}

function escapeStringLiteral(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}

/** Source strings already translated in a `translate <lang> strings:` file. */
export function extractOldStrings(translationContent: string): string[] {
  const re = /^[ \t]*old[ \t]+(["'])((?:\\.|(?!\1).)*)\1/gm;
  return Array.from(translationContent.matchAll(re), (m) => unescapeStringLiteral(m[2]));
}

/**
 * `existingOldStrings`: strings already translated for this language (see extractOldStrings).
 * Ren'Py refuses to start when one is translated twice, so they are left out.
 */
export function buildTranslationTemplate(
  lang: string,
  sourceFile: string,
  sourceContent: string,
  mode: TranslationTemplateId,
  existingOldStrings: Iterable<string> = [],
): string {
  const cleanLang = lang.trim().toLowerCase() || "korean";
  const header = `# Translation file (${cleanLang}) for ${sourceFile}\n`;
  // A translate block with no entries is a syntax error, so the examples are fully commented out.
  const stringsExample = `${header}\n# translate ${cleanLang} strings:\n#\n#     old "Hello"\n#     new "안녕하세요"\n`;
  if (mode === "empty") return stringsExample;
  if (mode === "strings") {
    const found: string[] = [];
    const seen = new Set<string>(existingOldStrings);
    const re = /_\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sourceContent)) !== null) {
      const val = unescapeStringLiteral(m[2]);
      if (val && !seen.has(val)) {
        seen.add(val);
        found.push(val);
      }
    }
    if (found.length === 0) return stringsExample;
    const entries = found
      .slice(0, 80)
      .map((s) => `    old "${escapeStringLiteral(s)}"\n    new "${escapeStringLiteral(s)}"`)
      .join("\n\n");
    return `${header}\ntranslate ${cleanLang} strings:\n\n${entries}\n`;
  }
  // Dialogue block ids contain a hash of each line, so only Ren'Py itself can generate them.
  return [
    header,
    "# 대사 번역 블록의 ID는 Ren'Py가 대사마다 계산하므로 직접 만들 수 없습니다.",
    `# Ren'Py 런처에서 프로젝트를 선택하고 '번역 생성(Generate Translations)'에 ${cleanLang}을(를) 입력하면`,
    `# game/tl/${cleanLang}/ 폴더에 원문이 포함된 번역 블록이 만들어집니다.`,
    "#",
    "# 생성되는 블록의 예:",
    `# translate ${cleanLang} <라벨>_<해시>:`,
    '#     # "원본 대사"',
    '#     "번역된 대사"',
    "",
  ].join("\n");
}

export const ACCENT_SWATCHES = [
  { hex: "#3b82f6", label: "코발트 블루" },
  { hex: "#0ea5e9", label: "스카이" },
  { hex: "#8b5cf6", label: "바이올렛" },
  { hex: "#ec4899", label: "로즈" },
  { hex: "#f59e0b", label: "앰버" },
  { hex: "#10b981", label: "에메랄드" },
] as const;

export const RESOLUTION_PRESETS = [
  { id: "fhd", label: "1920 × 1080 (FHD)", width: 1920, height: 1080 },
  { id: "hd", label: "1280 × 720 (HD)", width: 1280, height: 720 },
  { id: "hdplus", label: "1600 × 900", width: 1600, height: 900 },
  { id: "custom", label: "사용자 지정", width: 1280, height: 720 },
] as const;

export function slugifyBuildName(raw: string): string {
  let out = "";
  let prevSep = false;
  for (const ch of raw.trim()) {
    const lower = ch.toLowerCase();
    if (/^[a-z0-9]$/.test(lower)) {
      out += lower;
      prevSep = false;
    } else if (/^[\s\-_]$/.test(lower) && out.length > 0 && !prevSep) {
      out += "_";
      prevSep = true;
    }
  }
  const trimmed = out.replace(/^[_-]+|[_-]+$/g, "");
  return trimmed || "my_renpy_game";
}

export function validateBuildName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "빌드 이름(build.name)을 입력해 주세요.";
  if (!/^[A-Za-z0-9]/.test(trimmed)) return "build.name은 영문 또는 숫자로 시작해야 합니다.";
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    return "build.name은 영문, 숫자, 밑줄(_), 하이픈(-)만 사용할 수 있습니다.";
  }
  return null;
}

export function validateFolderName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "프로젝트 폴더 이름을 입력해 주세요.";
  if (trimmed === "." || trimmed === ".." || trimmed.includes("..")) {
    return "폴더 이름에 '..' 또는 '.'을 사용할 수 없습니다.";
  }
  if (/[\\/:*?"<>|]/.test(trimmed)) {
    return "폴더 이름에 \\ / : * ? \" < > | 문자를 사용할 수 없습니다.";
  }
  if (isWindowsReservedName(trimmed)) {
    return `Windows 예약 이름은 폴더 이름으로 사용할 수 없습니다: ${trimmed}`;
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function parentDirOf(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const slash = normalized.lastIndexOf("/");
  if (slash <= 0) return "";
  return normalized.slice(0, slash);
}

export function defaultExportDestination(projectRoot: string, buildName: string, version: string): string {
  const safeName = slugifyBuildName(buildName || "game");
  const safeVer = (version || "1.0").trim().replace(/[^\w.-]/g, "_") || "1.0";
  const parent = parentDirOf(projectRoot);
  const sep = projectRoot.includes("\\") ? "\\" : "/";
  const folder = `${safeName}-${safeVer}-dists`;
  if (!parent) return folder;
  return `${parent.replace(/\//g, sep)}${sep}${folder}`;
}

export function previewTemplateFiles(opts: Pick<NewProjectOptions, "template" | "language">): string[] {
  const files = ["project.json", "game/options.rpy", "game/gui.rpy", "game/screens.rpy"];
  if (opts.template === "multichapter") {
    files.push("game/characters.rpy", "game/script.rpy", "game/chapter1.rpy");
  } else {
    files.push("game/script.rpy");
  }
  if (opts.language === "korean") {
    files.push("game/tl/None/common.rpy", "game/tl/None/screens.rpy");
  }
  files.push("game/images/", "game/audio/", "game/gui/", "game/fonts/");
  return files;
}

function escapeRenpyStr(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "").replace(/\n/g, "\\n");
}

/** Escapes user text shown inside dialogue, where `[` starts interpolation and `{` a text tag. */
function escapeRenpyDialogue(s: string): string {
  return escapeRenpyStr(s).replace(/\[/g, "[[").replace(/\{/g, "{{");
}

function stripCommentOutsideQuotes(s: string): string {
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < s.length; i += 1) {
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

function unescapePyLinear(inner: string): string {
  let out = "";
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "\\" && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === '"' || next === "'" || next === "\\") out += next;
      else out += "\\" + next;
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Follows quotes and brackets from `from` to the end of the logical statement. `codeEnd` excludes a
 * trailing comment and spaces; `stmtEnd` is the offset of the newline that ends it.
 */
function logicalStatementEnd(text: string, from: number): { codeEnd: number; stmtEnd: number } {
  const trimmedEnd = (end: number) => from + text.slice(from, end).trimEnd().length;
  const lineEnd = (at: number) => {
    const n = text.indexOf("\n", at);
    return n < 0 ? text.length : n;
  };
  let quote: string | null = null;
  let depth = 0;
  let i = from;
  while (i < text.length) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i += 2;
      else if (text.startsWith(quote, i)) {
        i += quote.length;
        quote = null;
      } else i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = text.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      i += quote.length;
      continue;
    }
    if ("([{".includes(ch)) depth += 1;
    else if (")]}".includes(ch)) depth = Math.max(0, depth - 1);
    else if (ch === "\\" && text.startsWith("\r\n", i + 1)) i += 2;
    else if (ch === "\\" && text[i + 1] === "\n") i += 1;
    else if (ch === "#") {
      if (depth === 0) return { codeEnd: trimmedEnd(i), stmtEnd: lineEnd(i) };
      i = lineEnd(i);
      continue;
    } else if (ch === "\n" && depth === 0) return { codeEnd: trimmedEnd(i), stmtEnd: i };
    i += 1;
  }
  if (!quote && depth === 0) return { codeEnd: trimmedEnd(text.length), stmtEnd: text.length };
  // Unterminated string or bracket: treat only this line as the statement.
  const end = lineEnd(from);
  return { codeEnd: from + stripCommentOutsideQuotes(text.slice(from, end)).length, stmtEnd: end };
}

/** Value range of the define in effect: a later definition of the same key overrides earlier ones. */
function findDefine(text: string, key: string): { start: number; end: number } | null {
  const head = new RegExp(`[ \\t\\ufeff]*define[ \\t]+${key.replace(/\./g, "\\.")}[ \\t]*=[ \\t]*`, "y");
  let found: { start: number; end: number } | null = null;
  let pos = 0;
  while (pos < text.length) {
    head.lastIndex = pos;
    const isDefine = head.test(text);
    const start = isDefine ? head.lastIndex : pos;
    const { codeEnd, stmtEnd } = logicalStatementEnd(text, start);
    if (isDefine) found = { start, end: codeEnd };
    pos = stmtEnd + 1;
  }
  return found;
}

function escapeTripleStr(s: string): string {
  const out = s.replace(/\\/g, "\\\\").replace(/"""/g, '\\"\\"\\"').replace(/\r/g, "");
  return out.replace(/"+$/, (m) => '\\"'.repeat(m.length));
}

function unquotePy(raw: string): string {
  let s = raw.trim();
  // `_p` ignores the blank edges its template puts around the paragraphs.
  const paragraphs = s.match(/^_p\((.*)\)$/s);
  if (paragraphs) return unquotePy(paragraphs[1]).trim();
  const wrap = s.match(/^_\((.*)\)$/s);
  if (wrap) s = wrap[1].trim();
  if (s.startsWith('"""') && s.endsWith('"""') && s.length >= 6) {
    return unescapePyLinear(s.slice(3, -3));
  }
  if (s.startsWith("'''") && s.endsWith("'''") && s.length >= 6) {
    return unescapePyLinear(s.slice(3, -3));
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.length >= 2) {
      return unescapePyLinear(s.slice(1, -1));
    }
  }
  return s;
}

/** Code of the `define` in effect, without its trailing comment. */
export function extractDefine(text: string, key: string): string | null {
  const found = findDefine(text, key);
  return found && text.slice(found.start, found.end).replace(/\r\n/g, "\n");
}

function upsertDefine(text: string, key: string, rhs: string): string {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const value = rhs.replace(/\r?\n/g, nl);
  const found = findDefine(text, key);
  // Only the value is replaced: indentation, trailing comment and line endings stay.
  if (found) return text.slice(0, found.start) + value + text.slice(found.end);
  const lastLine = text.slice(text.lastIndexOf("\n") + 1);
  let out = text;
  if (lastLine.trim()) out += nl;
  if (out) out += nl;
  return `${out}define ${key} = ${value}`;
}

/** Sets each `define` in effect (or appends it), the same way the desktop app patches gui.rpy. */
export function patchRpyDefines(content: string, defines: { key: string; rhs: string }[]): string {
  return defines.reduce((text, d) => upsertDefine(text, d.key.trim(), d.rhs.trim()), content);
}

const ARCHIVE_START = "    # --- Ren'Py Studio Archive Rules ---";
const ARCHIVE_END = "    # --- End Ren'Py Studio Archive Rules ---";

function hasArchivePattern(optionsText: string, exts: string[]): boolean {
  return optionsText.split("\n").some((raw) => {
    const t = raw.replace(/\r$/, "").trim();
    if (t.startsWith("#") || !t.startsWith("build.classify(") || !t.includes("archive")) return false;
    const lower = t.toLowerCase();
    return exts.some((e) => lower.includes(e));
  });
}

export function parseOptionsAndGui(
  optionsText: string,
  guiText: string,
  fallbackName: string,
  hasStartLabel: boolean,
  hasOptionsRpy = true,
  hasGuiRpy = true,
  hasAndroidConfig = false,
): ProjectBuildConfig {
  const game_title = extractDefine(optionsText, "config.name")
    ? unquotePy(extractDefine(optionsText, "config.name")!)
    : fallbackName;
  const build_name = extractDefine(optionsText, "build.name")
    ? unquotePy(extractDefine(optionsText, "build.name")!)
    : slugifyBuildName(fallbackName);
  const versionRaw = extractDefine(optionsText, "config.version") ?? extractDefine(optionsText, "build.version");
  const version = versionRaw ? unquotePy(versionRaw) : "1.0";
  const saveRaw = extractDefine(optionsText, "config.save_directory");
  const save_directory = saveRaw ? unquotePy(saveRaw) : `${slugifyBuildName(build_name)}-saves`;
  const aboutRaw = extractDefine(optionsText, "gui.about");
  const about_text = aboutRaw ? unquotePy(aboutRaw) : "";

  const boolOf = (k: string, def: boolean) => {
    const v = extractDefine(optionsText, k)?.trim();
    if (v === "True") return true;
    if (v === "False") return false;
    return def;
  };

  let resolution_width = 1280;
  let resolution_height = 720;
  const initMatch = guiText.match(/^\s*gui\.init\(\s*(\d+)\s*,\s*(\d+)\s*\)/m);
  if (initMatch) {
    resolution_width = Number(initMatch[1]);
    resolution_height = Number(initMatch[2]);
  }

  const validation_warnings: string[] = [];
  if (!hasOptionsRpy) validation_warnings.push("game/options.rpy 파일이 없습니다. 저장하면 새로 생성됩니다.");
  const buildErr = validateBuildName(build_name);
  if (buildErr) validation_warnings.push(buildErr);
  if (!hasStartLabel) validation_warnings.push("프로젝트에 진입 라벨(label start:)이 없습니다.");

  return {
    game_title,
    build_name,
    version,
    save_directory,
    about_text,
    has_sound: boolOf("config.has_sound", true),
    has_music: boolOf("config.has_music", true),
    has_voice: boolOf("config.has_voice", false),
    archive_images: hasArchivePattern(optionsText, [".png", ".jpg", ".webp"]),
    archive_audio: hasArchivePattern(optionsText, [".ogg", ".opus", ".mp3", ".wav"]),
    archive_scripts: hasArchivePattern(optionsText, [".rpyc", ".rpy"]),
    resolution_width,
    resolution_height,
    has_options_rpy: hasOptionsRpy,
    has_gui_rpy: hasGuiRpy,
    has_android_config: hasAndroidConfig,
    validation_warnings,
  };
}

function upsertArchiveRules(optionsText: string, cfg: ProjectBuildConfig): string {
  const nl = optionsText.includes("\r\n") ? "\r\n" : "\n";
  const cleaned: string[] = [];
  let skip = false;
  for (const raw of optionsText.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (line.trim() === ARCHIVE_START.trim()) {
      skip = true;
      continue;
    }
    if (skip) {
      if (line.trim() === ARCHIVE_END.trim()) skip = false;
      continue;
    }
    cleaned.push(line);
  }
  const rules: string[] = [];
  if (cfg.archive_images) {
    rules.push("    build.classify('game/**.png', 'archive')");
    rules.push("    build.classify('game/**.jpg', 'archive')");
    rules.push("    build.classify('game/**.jpeg', 'archive')");
    rules.push("    build.classify('game/**.webp', 'archive')");
  }
  if (cfg.archive_audio) {
    rules.push("    build.classify('game/**.ogg', 'archive')");
    rules.push("    build.classify('game/**.opus', 'archive')");
    rules.push("    build.classify('game/**.mp3', 'archive')");
    rules.push("    build.classify('game/**.wav', 'archive')");
  }
  if (cfg.archive_scripts) {
    rules.push("    build.classify('game/**.rpyc', 'archive')");
  }
  if (rules.length > 0) {
    const block = [ARCHIVE_START, ...rules, ARCHIVE_END];
    const initIdx = cleaned.findIndex((l) => l.trim() === "init python:" && !l.startsWith(" "));
    if (initIdx >= 0) {
      let at = initIdx + 1;
      while (at < cleaned.length && (cleaned[at].trim() === "" || cleaned[at].startsWith(" ") || cleaned[at].startsWith("\t"))) {
        at += 1;
      }
      while (at > initIdx + 1 && cleaned[at - 1].trim() === "") at -= 1;
      cleaned.splice(at, 0, ...block);
    } else {
      cleaned.push("", "init python:", ...block);
    }
  }
  return cleaned.join(nl);
}

export function patchOptionsAndGui(
  optionsText: string,
  guiText: string,
  cfg: ProjectBuildConfig,
): { optionsText: string; guiText: string } {
  const err = validateBuildName(cfg.build_name);
  if (err) throw new Error(err);

  let nextOpt = optionsText || "## Ren'Py Studio로 생성된 options.rpy\n\n";
  // Unchanged fields keep their original code; missing ones are filled in.
  const current = parseOptionsAndGui(optionsText, guiText, "", true);
  const set = (key: string, changed: boolean, rhs: string) => {
    if (changed || !findDefine(nextOpt, key)) nextOpt = upsertDefine(nextOpt, key, rhs);
  };
  const quoted = (v: string) => `"${escapeRenpyStr(v.trim())}"`;
  const differs = (a: string, b: string) => a.replace(/\r\n/g, "\n").trim() !== b.replace(/\r\n/g, "\n").trim();

  set("config.name", differs(cfg.game_title, current.game_title), `_(${quoted(cfg.game_title)})`);
  set("build.name", differs(cfg.build_name, current.build_name), quoted(cfg.build_name));
  const versionChanged = differs(cfg.version, current.version);
  set("config.version", versionChanged, quoted(cfg.version));
  set("build.version", versionChanged, quoted(cfg.version));
  if (cfg.save_directory.trim()) {
    set("config.save_directory", differs(cfg.save_directory, current.save_directory), quoted(cfg.save_directory));
  }
  const about = escapeTripleStr(cfg.about_text.trim());
  const aboutIsParagraphs = extractDefine(optionsText, "gui.about")?.startsWith("_p(") ?? false;
  set(
    "gui.about",
    differs(cfg.about_text, current.about_text),
    aboutIsParagraphs ? `_p("""\n${about}\n""")` : `_("""${about}""")`,
  );
  set("config.has_sound", cfg.has_sound !== current.has_sound, cfg.has_sound ? "True" : "False");
  set("config.has_music", cfg.has_music !== current.has_music, cfg.has_music ? "True" : "False");
  set("config.has_voice", cfg.has_voice !== current.has_voice, cfg.has_voice ? "True" : "False");
  if (
    cfg.archive_images !== current.archive_images ||
    cfg.archive_audio !== current.archive_audio ||
    cfg.archive_scripts !== current.archive_scripts
  ) {
    nextOpt = upsertArchiveRules(nextOpt, cfg);
  }

  let nextGui = guiText;
  if (nextGui && cfg.resolution_width >= 320 && cfg.resolution_height >= 240) {
    nextGui = nextGui.replace(
      /^(\s*)gui\.init\(\s*\d+\s*,\s*\d+\s*\)/m,
      `$1gui.init(${cfg.resolution_width}, ${cfg.resolution_height})`,
    );
  }
  return { optionsText: nextOpt, guiText: nextGui };
}

export function generateBrowserStarterFiles(opts: NewProjectOptions): Record<string, string> {
  const title = escapeRenpyStr(opts.game_title.trim() || "My Game");
  const spokenTitle = escapeRenpyDialogue(opts.game_title.trim() || "My Game");
  const ver = escapeRenpyStr(opts.version.trim() || "1.0");
  const buildName = opts.build_name.trim() || slugifyBuildName(opts.game_title);
  const accent = /^#[0-9a-fA-F]{6}$/.test(opts.accent_color) ? opts.accent_color : "#3b82f6";
  const isLight = opts.theme_mode === "light";
  const bgMain = isLight ? 'Solid("#f2f4f8")' : 'Solid("#151922")';
  const bgGame = isLight ? 'Solid("#e6ebf2")' : 'Solid("#10141c")';

  const optionsRpy = [
    "## Ren'Py Studio로 생성된 프로젝트 설정 파일입니다.",
    `define config.name = _("${title}")`,
    "define gui.show_name = True",
    `define config.version = "${ver}"`,
    `define gui.about = _("""${escapeTripleStr(opts.about_text.trim())}""")`,
    `define build.name = "${buildName}"`,
    `define build.version = "${ver}"`,
    `define config.has_sound = ${opts.has_sound ? "True" : "False"}`,
    `define config.has_music = ${opts.has_music ? "True" : "False"}`,
    `define config.has_voice = ${opts.has_voice ? "True" : "False"}`,
    `define config.save_directory = "${buildName}-saves"`,
    'define config.window_icon = "gui/window_icon.png"',
    "",
    "init python:",
    "    build.classify('**~', None)",
    "    build.classify('**.bak', None)",
    "    build.classify('**/.**', None)",
    "    build.documentation('*.html')",
    "    build.documentation('*.txt')",
    "",
  ].join("\n");

  const guiRpy = [
    "init offset = -2",
    "",
    "init python:",
    `    gui.init(${opts.resolution_width}, ${opts.resolution_height})`,
    "",
    `define gui.accent_color = '${accent}'`,
    `define gui.main_menu_background = ${bgMain}`,
    `define gui.game_menu_background = ${bgGame}`,
    'define gui.text_font = "DejaVuSans.ttf"',
    opts.language === "korean" || opts.language === "japanese"
      ? '\ninit 1 python:\n    if renpy.loadable("SourceHanSansLite.ttf"):\n        gui.system_font = gui.text_font = gui.name_text_font = gui.interface_text_font = "SourceHanSansLite.ttf"'
      : "",
    "",
  ].join("\n");

  const files: Record<string, string> = {
    "options.rpy": optionsRpy,
    "gui.rpy": guiRpy,
  };

  if (opts.template === "blank") {
    files["script.rpy"] =
      opts.language === "korean"
        ? `# ${title}\n\nlabel start:\n    "새 Ren'Py 프로젝트가 준비되었습니다."\n    return\n`
        : opts.language === "japanese"
          ? `# ${title}\n\nlabel start:\n    "新しい Ren'Py プロジェクトの準備ができました。"\n    return\n`
          : `# ${title}\n\nlabel start:\n    "Your new Ren'Py project is ready."\n    return\n`;
  } else if (opts.template === "multichapter") {
    if (opts.language === "korean") {
      files["characters.rpy"] = `define mc = Character("주인공", color="${accent}")\ndefine h = Character("아린", color="#ffd166")\n`;
      files["script.rpy"] = `# ${title}\n\nlabel start:\n    "새로운 이야기가 시작됩니다."\n    jump chapter1\n`;
      files["chapter1.rpy"] = `label chapter1:\n    mc "오늘부터 이곳에서 새로운 장이 열린다."\n    h "준비됐어? 같이 시작해 보자."\n    menu:\n        "좋아, 출발하자!":\n            h "멋져! 그럼 첫 장면을 채워 보자."\n        "조금 더 둘러볼게.":\n            mc "images/ 폴더에 에셋을 넣으면 바로 미리 볼 수 있다."\n    return\n`;
    } else if (opts.language === "japanese") {
      files["characters.rpy"] = `define mc = Character("主人公", color="${accent}")\ndefine h = Character("アリン", color="#ffd166")\n`;
      files["script.rpy"] = `# ${title}\n\nlabel start:\n    "新しい物語が始まります。"\n    jump chapter1\n`;
      files["chapter1.rpy"] = `label chapter1:\n    mc "今日からここから新しい章が始まる。"\n    h "準備はいい？一緒に始めよう。"\n    return\n`;
    } else {
      files["characters.rpy"] = `define mc = Character("Protagonist", color="${accent}")\ndefine h = Character("Arin", color="#ffd166")\n`;
      files["script.rpy"] = `# ${title}\n\nlabel start:\n    "A new story begins."\n    jump chapter1\n`;
      files["chapter1.rpy"] = `label chapter1:\n    mc "Today marks the beginning of a new chapter."\n    h "Ready to build your first scene together?"\n    return\n`;
    }
  } else {
    files["script.rpy"] =
      opts.language === "korean"
        ? `# ${title}\ndefine p = Character("나", color="${accent}")\ndefine a = Character("아린", color="#ffd166")\n\nlabel start:\n    "여기는 ${spokenTitle}의 첫 번째 장면입니다."\n    a "반가워! 왼쪽 탐색기에서 이미지나 오디오를 추가해 장면을 꾸며 봐."\n\n    menu:\n        "이야기를 바로 시작한다":\n            jump route_a\n        "먼저 설정을 둘러본다":\n            jump route_b\n\nlabel route_a:\n    p "좋아, 첫 번째 분기로 이동했어."\n    a "플로우차트 탭에서 분기 구조를 한눈에 확인할 수 있어."\n    return\n\nlabel route_b:\n    p "상단 메뉴에서 프로젝트 설정과 내보내기 옵션을 열 수 있어."\n    a "준비되면 언제든 게임을 실행해 봐!"\n    return\n`
        : opts.language === "japanese"
          ? `# ${title}\ndefine p = Character("自分", color="${accent}")\ndefine a = Character("アリン", color="#ffd166")\n\nlabel start:\n    "ここは ${spokenTitle} の最初のシーンです。"\n    a "こんにちは！左のエクスプローラーから素材を追加してみよう。"\n\n    menu:\n        "物語を始める":\n            jump route_a\n        "設定を見る":\n            jump route_b\n\nlabel route_a:\n    p "最初のルートに進んだ。"\n    return\n\nlabel route_b:\n    p "上部メニューからプロジェクト設定を開ける。"\n    return\n`
          : `# ${title}\ndefine p = Character("Me", color="${accent}")\ndefine a = Character("Arin", color="#ffd166")\n\nlabel start:\n    "Welcome to the first scene of ${spokenTitle}."\n    a "Hello! Add images and audio from the Explorer to bring your story to life."\n\n    menu:\n        "Jump straight into the story":\n            jump route_a\n        "Explore project settings first":\n            jump route_b\n\nlabel route_a:\n    p "Great, we took the first branch."\n    return\n\nlabel route_b:\n    p "Open Project Settings or Export anytime from the File menu."\n    return\n`;
  }

  return files;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Pure-TS store-method PKZIP builder for browser preview downloads (desktop uses Rust zip crate). */
export function buildZipBlob(entries: { path: string; content: string | Uint8Array }[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path.replace(/\\/g, "/"));
    const data = typeof entry.content === "string" ? encoder.encode(entry.content) : entry.content;
    const crc = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, data);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd] as BlobPart[], { type: "application/zip" });
}
