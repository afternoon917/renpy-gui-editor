export interface LogLocation {
  /** Path relative to game/, slash separated (the form openFile expects) */
  path: string;
  line: number;
}

/** Ren'Py traceback / parse error: File "game/script.rpy", line 12 */
const TRACEBACK_RE = /File\s+(["'])((?:(?!\1).)+?\.rpy)c?\1,\s*line\s+(\d+)/u;
/** Lint and editor output: game/script.rpy:12 */
const COLON_RE = /\.rpyc?:(\d+)/gu;
const DRIVE_RE = /(?:^|[^\p{L}\p{N}])([A-Za-z]:[\\/][^:"<>|?*]*)$/u;
const ROOTED_RE = /(?:^|[\s"'([])([\\/]{1,2}[^\s\\/:"][^:"<>|?*]*)$/u;
const GAME_REL_RE = /(?:^|[\s"'([:=])((?:\.[\\/])?game[\\/][^:"<>|?*]*)$/u;
const BARE_RE = /[^\s:"'<>|?*()[\]]+$/u;

/** Slash separators, without the Windows \\?\ verbatim prefix */
function toSlash(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/\/\?\//, "");
}

/** null when the path is outside the open project (e.g. the engine's renpy/common) */
function toGameRelative(raw: string, gamePath: string | null | undefined): string | null {
  const path = toSlash(raw.trim()).replace(/^(?:\.\/)+/, "").replace(/([^/])\/{2,}/g, "$1/");
  let rel: string;
  if (/^[A-Za-z]:\//.test(path) || path.startsWith("/")) {
    const base = gamePath ? `${toSlash(gamePath).replace(/\/+$/, "")}/` : "";
    if (!base) return null;
    const head = path.slice(0, base.length);
    const windows = /^(?:[A-Za-z]:|\/\/)/.test(base);
    if (windows ? head.toLowerCase() !== base.toLowerCase() : head !== base) return null;
    rel = path.slice(base.length);
  } else if (/^renpy\//i.test(path)) {
    return null;
  } else {
    rel = path.replace(/^game\//i, "");
  }
  if (!rel || rel.split("/").includes("..")) return null;
  return rel;
}

/** Finds the script location a console line points at, if it is inside the open project. */
export function parseLogLocation(line: string, gamePath?: string | null): LogLocation | null {
  const tb = TRACEBACK_RE.exec(line);
  if (tb) {
    const path = toGameRelative(tb[2], gamePath);
    return path ? { path, line: Number(tb[3]) } : null;
  }
  let from = 0;
  for (const m of line.matchAll(COLON_RE)) {
    // Paths may contain spaces, so look for a recognisable start before falling back to one word.
    const text = line.slice(from, m.index + ".rpy".length);
    from = m.index + m[0].length;
    const raw =
      DRIVE_RE.exec(text)?.[1] ?? ROOTED_RE.exec(text)?.[1] ?? GAME_REL_RE.exec(text)?.[1] ?? BARE_RE.exec(text)?.[0];
    const path = raw ? toGameRelative(raw, gamePath) : null;
    if (path) return { path, line: Number(m[1]) };
  }
  return null;
}
