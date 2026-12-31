import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  buildZipBlob,
  generateBrowserStarterFiles,
  parseOptionsAndGui,
  patchOptionsAndGui,
  patchRpyDefines,
  slugifyBuildName,
} from "./projectHelpers";
import {
  applyEditPatch,
  buildFlowGraphFromFiles,
  deriveImageSpec,
  evaluateSceneState,
  extractCharactersFromFiles,
  parseScript,
} from "./renpyParser";
import type {
  ApplyGuiDesignRequest,
  ApplyGuiDesignResult,
  BlockEditPatch,
  EditorSettings,
  ExportArtifactEntry,
  ExportDoneEvent,
  ExportGameRequest,
  FlowGraph,
  GuiDesignLoadResult,
  ManagedProjectInfo,
  NewProjectOptions,
  ProjectBuildConfig,
  ProjectIndex,
  RuntimeCapabilities,
  SceneState,
  ScriptFilePayload,
  ScriptSummary,
  SdkExportCapabilities,
  ZipBase64ExportResult,
  ZipExportResult,
} from "./types";

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const DEFAULT_WEB_CAPABILITIES: RuntimeCapabilities = {
  platform: "web",
  is_mobile: false,
  can_run_renpy: false,
  can_pick_directory: false,
  can_open_explorer: false,
  projects_dir: null,
};

let cachedRuntimeCaps: RuntimeCapabilities | null = null;

export async function getRuntimeCapabilities(): Promise<RuntimeCapabilities> {
  if (!isTauri()) {
    cachedRuntimeCaps = DEFAULT_WEB_CAPABILITIES;
    return DEFAULT_WEB_CAPABILITIES;
  }
  try {
    const caps = await invoke<RuntimeCapabilities>("get_runtime_capabilities");
    cachedRuntimeCaps = caps;
    return caps;
  } catch {
    const fallback: RuntimeCapabilities = {
      platform: "desktop",
      is_mobile: false,
      can_run_renpy: true,
      can_pick_directory: true,
      can_open_explorer: true,
      projects_dir: null,
    };
    cachedRuntimeCaps = fallback;
    return fallback;
  }
}

export function isMobileRuntime(): boolean {
  return Boolean(cachedRuntimeCaps?.is_mobile);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export async function fileToBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  return bytesToBase64(buf);
}

export function base64ToBlob(b64: string, mime: string): Blob {
  const clean = b64.includes(";base64,") ? b64.slice(b64.indexOf(";base64,") + 8) : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return new Blob([out], { type: mime });
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export interface SaveScriptOptions {
  lineEnding?: "lf" | "crlf";
  hasBom?: boolean;
  expectedHash?: string | null;
  force?: boolean;
}

export const EXTERNAL_CONFLICT_PREFIX = "EXTERNAL_CONFLICT:";

export function isExternalConflictError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes(EXTERNAL_CONFLICT_PREFIX);
}

export const EXTERNAL_MISSING_PREFIX = "EXTERNAL_MISSING:";

/** 저장하려는 파일이 앱 밖에서 삭제되었거나 이름이 바뀐 경우 */
export function isExternalMissingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes(EXTERNAL_MISSING_PREFIX);
}

export function detectLineEnding(text: string): "lf" | "crlf" {
  let crlf = 0;
  let lf = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\r" && text[i + 1] === "\n") {
      crlf += 1;
      i += 1;
    } else if (text[i] === "\n") {
      lf += 1;
    }
  }
  return crlf > 0 && crlf >= lf ? "crlf" : "lf";
}

export function formatTextForDisk(content: string, lineEnding: "lf" | "crlf", hasBom: boolean): string {
  const stripped = content.startsWith("\uFEFF") ? content.slice(1) : content;
  const normalized = stripped.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const withLe = lineEnding === "crlf" ? normalized.replace(/\n/g, "\r\n") : normalized;
  return hasBom ? `\uFEFF${withLe}` : withLe;
}

function hashTextSync(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}-${text.length.toString(16)}`;
}

// Browser preview in-memory virtual FS backed by public/sample-project/
interface BrowserSession {
  files: Map<string, string>;
  meta: Map<string, { hasBom: boolean; lineEnding: "lf" | "crlf"; contentHash: string }>;
  encodingWarnings: Map<string, string>;
  index: ProjectIndex;
}
/** 프로젝트 루트별 세션. 다른 프로젝트를 읽거나 열어도 이미 열려 있던 프로젝트의 파일은 남는다. */
const browserSessions = new Map<string, BrowserSession>();
const SAMPLE_ROOT = "/sample-project";

function browserSession(root: string): BrowserSession {
  const session = browserSessions.get(root);
  if (!session) throw new Error(`이 브라우저 세션에 없는 프로젝트입니다: ${root}`);
  return session;
}

const NON_UTF8_WARNING =
  "UTF-8이 아닌 인코딩(예: CP949/EUC-KR) 바이트가 포함되어 읽기 전용으로 열었습니다. 원본 손상을 막기 위해 저장이 잠겨 있습니다. 외부 편집기에서 UTF-8로 변환한 뒤 다시 열어 주세요.";
const SETTINGS_KEY = "renpy-studio-settings-v1";

const DEFAULT_SETTINGS: EditorSettings = {
  engine_mode: "rust_loader",
  rust_loader_dir: "",
  python_exe: "",
  sdk_exe_path: "",
  rust_accel_enabled: true,
  rpyc_prefetch_enabled: true,
};

const browserObjectUrls = new Set<string>();

function registerBrowserObjectUrl(url: string): string {
  browserObjectUrls.add(url);
  return url;
}

function revokeBrowserObjectUrl(url: string | null | undefined): void {
  if (url && browserObjectUrls.delete(url)) {
    URL.revokeObjectURL(url);
  }
}

export function revokeAllBrowserObjectUrls(): void {
  for (const url of browserObjectUrls) {
    URL.revokeObjectURL(url);
  }
  browserObjectUrls.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", revokeAllBrowserObjectUrls);
}

function encodePathSegments(path: string): string {
  return path.split("/").map((seg) => encodeURIComponent(seg)).join("/");
}

export function assetUrl(absOrRelPath: string | null | undefined, _gamePath?: string): string | null {
  if (!absOrRelPath) return null;
  if (absOrRelPath.startsWith("blob:") || absOrRelPath.startsWith("data:")) {
    return absOrRelPath;
  }
  if (isTauri()) {
    return convertFileSrc(absOrRelPath);
  }
  // Browser fallback serves mirrored sample project from /sample-project/game/...
  if (absOrRelPath.startsWith("/sample-project/")) return encodePathSegments(absOrRelPath);
  return encodePathSegments(`/sample-project/game/${absOrRelPath.replace(/^\/+/, "")}`);
}

/** 앱이 직접 고친 파일도 디스크 해시를 갱신해, 열려 있던 버퍼가 충돌 없이 덮어쓰지 않게 한다. */
function writeBrowserFile(session: BrowserSession, relPath: string, content: string): void {
  const meta = session.meta.get(relPath);
  const lineEnding = meta?.lineEnding ?? detectLineEnding(content);
  const hasBom = meta?.hasBom ?? false;
  const diskText = formatTextForDisk(content, lineEnding, hasBom);
  session.files.set(relPath, diskText.startsWith("\uFEFF") ? diskText.slice(1) : diskText);
  session.meta.set(relPath, { hasBom, lineEnding, contentHash: hashTextSync(diskText) });
}

function buildBrowserScriptSummaries(files: Map<string, string>): ScriptSummary[] {
  const scripts: ScriptSummary[] = [];
  for (const [rel, text] of files.entries()) {
    const blocks = parseScript(text);
    const labels = blocks
      .filter((b) => b.kind.type === "label")
      .map((b) => ({ name: b.kind.type === "label" ? b.kind.name : "", line: b.start_line }));
    scripts.push({ rel_path: rel, labels });
  }
  scripts.sort((a, b) => {
    const aTl = a.rel_path.startsWith("tl/") ? 1 : 0;
    const bTl = b.rel_path.startsWith("tl/") ? 1 : 0;
    if (aTl !== bTl) return aTl - bTl;
    return a.rel_path.localeCompare(b.rel_path);
  });
  return scripts;
}

function browserCharacters(files: Map<string, string>): ProjectIndex["characters"] {
  return extractCharactersFromFiles(Object.fromEntries(Array.from(files.entries()).filter(([k]) => !k.startsWith("tl/"))));
}

function refreshBrowserIndex(session: BrowserSession): ProjectIndex {
  session.index = {
    ...session.index,
    scripts: buildBrowserScriptSummaries(session.files),
    characters: browserCharacters(session.files),
  };
  return session.index;
}

function uniqueBrowserRelPath(existing: Set<string>, subdir: string, fileName: string): string {
  const cleanSub = subdir.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const cleanName = fileName.replace(/[\\/]/g, "_").trim() || "asset";
  const join = (n: string) => (cleanSub ? `${cleanSub}/${n}` : n);
  if (!existing.has(join(cleanName))) return join(cleanName);
  const dot = cleanName.lastIndexOf(".");
  const stem = dot > 0 ? cleanName.slice(0, dot) : cleanName;
  const ext = dot > 0 ? cleanName.slice(dot) : "";
  let i = 1;
  while (existing.has(join(`${stem}_${i}${ext}`))) i += 1;
  return join(`${stem}_${i}${ext}`);
}

async function openBrowserSample(): Promise<ProjectIndex> {
  if (!browserSessions.has(SAMPLE_ROOT)) {
    const loaded = await loadBrowserSampleProject();
    // 동시에 두 번 읽었으면 먼저 열린 쪽을 쓴다.
    if (!browserSessions.has(SAMPLE_ROOT)) browserSessions.set(SAMPLE_ROOT, loaded);
  }
  return refreshBrowserIndex(browserSession(SAMPLE_ROOT));
}

async function loadBrowserSampleProject(): Promise<BrowserSession> {
  const manifestRes = await fetch("/sample-project/manifest.json");
  if (!manifestRes.ok) throw new Error("샘플 프로젝트 manifest.json을 불러올 수 없습니다.");
  const manifest: { name: string; scripts: string[]; images: string[]; audio: string[] } = await manifestRes.json();

  const files: BrowserSession["files"] = new Map();
  const meta: BrowserSession["meta"] = new Map();
  const encodingWarnings: BrowserSession["encodingWarnings"] = new Map();
  const strictUtf8 = new TextDecoder("utf-8", { fatal: true });
  const lossyUtf8 = new TextDecoder("utf-8");
  for (const rel of manifest.scripts) {
    const res = await fetch(`/sample-project/game/${rel}`);
    let text = "";
    let hasBom = false;
    let contentHash = hashTextSync("");
    if (res.ok) {
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
      let rawText = "";
      try {
        rawText = strictUtf8.decode(buf);
      } catch {
        rawText = lossyUtf8.decode(buf);
        encodingWarnings.set(rel, NON_UTF8_WARNING);
      }
      contentHash = hashTextSync(rawText);
      text = rawText.startsWith("\uFEFF") ? rawText.slice(1) : rawText;
    }
    const lineEnding = detectLineEnding(text);
    files.set(rel, text);
    meta.set(rel, { hasBom, lineEnding, contentHash });
  }

  const images = manifest.images.map((rel) => {
    const { spec, tag, attrs } = deriveImageSpec(rel);
    return {
      rel_path: rel,
      abs_path: `/sample-project/game/${rel}`,
      spec,
      tag,
      attrs,
      explicit_def: false,
      is_gui: rel.toLowerCase().startsWith("gui/"),
    };
  });

  const audio = manifest.audio.map((rel) => ({
    rel_path: rel,
    abs_path: `/sample-project/game/${rel}`,
    name: rel.split("/").pop()?.replace(/\.[^.]+$/, "") ?? rel,
  }));

  const index: ProjectIndex = {
    root_path: SAMPLE_ROOT,
    game_path: `${SAMPLE_ROOT}/game`,
    name: manifest.name || "The Question (Ren'Py 공식 예제)",
    scripts: buildBrowserScriptSummaries(files),
    images,
    audio,
    asset_folders: deriveBrowserAssetFolders(images, audio),
    characters: browserCharacters(files),
  };
  return { files, meta, encodingWarnings, index };
}

export async function pickProjectFolder(): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await openDialog({ directory: true, multiple: false, title: "Ren'Py 프로젝트 폴더 선택" });
  return typeof selected === "string" ? selected : null;
}

export async function pickAssetFiles(kind: "image" | "audio"): Promise<string[]> {
  if (!isTauri()) return [];
  const selected = await openDialog({
    directory: false,
    multiple: true,
    title: kind === "image" ? "추가할 이미지 파일 선택" : "추가할 오디오 파일 선택",
    filters:
      kind === "image"
        ? [{ name: "이미지 파일", extensions: ["png", "jpg", "jpeg", "webp", "avif", "svg"] }]
        : [{ name: "오디오 파일", extensions: ["ogg", "opus", "mp3", "wav", "flac"] }],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function openProject(path: string): Promise<ProjectIndex> {
  if (isTauri()) return invoke<ProjectIndex>("open_project", { path });
  // Preserve in-memory created scripts and uploaded blob assets during refreshProjectIndex()
  return path === SAMPLE_ROOT ? openBrowserSample() : refreshBrowserIndex(browserSession(path));
}

export async function openSampleProject(): Promise<ProjectIndex> {
  if (isTauri()) return invoke<ProjectIndex>("open_sample_project");
  return openBrowserSample();
}

export async function readScriptFile(projectRoot: string, relPath: string): Promise<ScriptFilePayload> {
  if (isTauri()) return invoke<ScriptFilePayload>("read_script_file", { projectRoot, relPath });
  const session = browserSession(projectRoot);
  const content = session.files.get(relPath) ?? "";
  const meta = session.meta.get(relPath);
  const lineEnding = meta?.lineEnding ?? detectLineEnding(content);
  const hasBom = meta?.hasBom ?? false;
  const contentHash = meta?.contentHash ?? hashTextSync(formatTextForDisk(content, lineEnding, hasBom));
  return {
    rel_path: relPath,
    content,
    blocks: parseScript(content),
    encoding_warning: session.encodingWarnings.get(relPath) ?? null,
    has_bom: hasBom,
    line_ending: lineEnding,
    content_hash: contentHash,
  };
}

export async function saveScriptFile(
  projectRoot: string,
  relPath: string,
  content: string,
  opts?: SaveScriptOptions,
): Promise<ScriptFilePayload> {
  if (isTauri()) {
    return invoke<ScriptFilePayload>("save_script_file", {
      projectRoot,
      relPath,
      content,
      lineEnding: opts?.lineEnding ?? null,
      hasBom: opts?.hasBom ?? null,
      expectedHash: opts?.expectedHash ?? null,
      force: opts?.force ?? false,
    });
  }
  const session = browserSession(projectRoot);
  if (session.encodingWarnings.has(relPath) && content.includes("\uFFFD")) {
    throw new Error("UTF-8이 아닌 원본 파일을 깨진 문자(\uFFFD)가 포함된 상태로 덮어쓸 수 없습니다. 먼저 원본 파일을 UTF-8로 변환해 주세요.");
  }
  const existingMeta = session.meta.get(relPath);
  if (!opts?.force && opts?.expectedHash && existingMeta && existingMeta.contentHash !== opts.expectedHash) {
    throw new Error(`${EXTERNAL_CONFLICT_PREFIX}디스크의 '${relPath}' 파일이 외부에서 변경되었습니다.`);
  }
  const lineEnding = opts?.lineEnding ?? existingMeta?.lineEnding ?? detectLineEnding(content);
  const hasBom = opts?.hasBom ?? existingMeta?.hasBom ?? false;
  const diskText = formatTextForDisk(content, lineEnding, hasBom);
  const contentHash = hashTextSync(diskText);
  const cleanContent = diskText.startsWith("\uFEFF") ? diskText.slice(1) : diskText;
  session.encodingWarnings.delete(relPath);
  session.files.set(relPath, cleanContent);
  session.meta.set(relPath, { hasBom, lineEnding, contentHash });
  refreshBrowserIndex(session);
  return {
    rel_path: relPath,
    content: cleanContent,
    blocks: parseScript(cleanContent),
    encoding_warning: null,
    has_bom: hasBom,
    line_ending: lineEnding,
    content_hash: contentHash,
  };
}

export async function createScriptFile(projectRoot: string, relPath: string, content: string): Promise<ScriptFilePayload> {
  if (isTauri()) return invoke<ScriptFilePayload>("create_script_file", { projectRoot, relPath, content });
  const cleanRel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const normalized = cleanRel.toLowerCase().endsWith(".rpy") ? cleanRel : `${cleanRel}.rpy`;
  const session = browserSession(projectRoot);
  if (session.files.has(normalized)) {
    throw new Error(`이미 존재하는 파일입니다: ${normalized}`);
  }
  const lineEnding = detectLineEnding(content);
  const contentHash = hashTextSync(content);
  session.encodingWarnings.delete(normalized);
  session.files.set(normalized, content);
  session.meta.set(normalized, { hasBom: false, lineEnding, contentHash });
  refreshBrowserIndex(session);
  return {
    rel_path: normalized,
    content,
    blocks: parseScript(content),
    encoding_warning: null,
    has_bom: false,
    line_ending: lineEnding,
    content_hash: contentHash,
  };
}

export async function importAssetFiles(
  projectRoot: string,
  sourcePaths: string[],
  targetSubdir: string,
): Promise<{ added: string[]; index: ProjectIndex }> {
  return invoke<{ added: string[]; index: ProjectIndex }>("import_asset_files", {
    projectRoot,
    sourcePaths,
    targetSubdir,
  });
}

function deriveBrowserAssetFolders(
  images: ProjectIndex["images"],
  audio: ProjectIndex["audio"],
  existing: string[] = [],
): string[] {
  const dirs = new Set<string>(["images", "audio", ...existing]);
  const addAnc = (rel: string) => {
    const clean = rel.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const parts = clean.split("/").slice(0, -1).filter(Boolean);
    let cur = "";
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      const lower = cur.toLowerCase();
      if (lower === "images" || lower.startsWith("images/") || lower === "audio" || lower.startsWith("audio/") || lower === "gui" || lower.startsWith("gui/")) {
        dirs.add(cur);
      }
    }
  };
  for (const img of images) addAnc(img.rel_path);
  for (const aud of audio) addAnc(aud.rel_path);
  return Array.from(dirs).sort();
}

export async function createAssetFolder(
  projectRoot: string,
  relFolder: string,
): Promise<{ folder: string; index: ProjectIndex }> {
  if (isTauri()) {
    return invoke<{ folder: string; index: ProjectIndex }>("create_asset_folder", {
      projectRoot,
      relFolder,
    });
  }
  const session = browserSession(projectRoot);
  const idx = session.index;
  const clean = relFolder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const lower = clean.toLowerCase();
  if (
    !clean ||
    clean.split("/").some((s) => !s || s === "." || s === "..") ||
    !(lower === "images" || lower.startsWith("images/") || lower === "audio" || lower.startsWith("audio/") || lower === "gui" || lower.startsWith("gui/"))
  ) {
    throw new Error(`에셋 폴더는 images/, audio/, gui/ 아래에만 만들 수 있습니다: ${clean}`);
  }
  const folders = new Set(deriveBrowserAssetFolders(idx.images, idx.audio, idx.asset_folders));
  const parts = clean.split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur = cur ? `${cur}/${part}` : part;
    folders.add(cur);
  }
  session.index = { ...idx, asset_folders: Array.from(folders).sort() };
  return { folder: clean, index: session.index };
}

export async function moveAssetFile(
  projectRoot: string,
  fromRel: string,
  targetFolder: string,
): Promise<{ from: string; to: string; index: ProjectIndex }> {
  if (isTauri()) {
    return invoke<{ from: string; to: string; index: ProjectIndex }>("move_asset_file", {
      projectRoot,
      fromRel,
      targetFolder,
    });
  }
  const session = browserSession(projectRoot);
  const idx = session.index;
  const cleanFrom = fromRel.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  const cleanTarget = targetFolder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const fileName = cleanFrom.split("/").pop() ?? cleanFrom;
  const imgItem = idx.images.find((i) => i.rel_path === cleanFrom);
  const audItem = idx.audio.find((a) => a.rel_path === cleanFrom);
  if (!imgItem && !audItem) {
    throw new Error(`이동할 에셋 파일을 찾을 수 없습니다: ${cleanFrom}`);
  }
  const curDir = cleanFrom.includes("/") ? cleanFrom.slice(0, cleanFrom.lastIndexOf("/")) : "";
  if (curDir === cleanTarget) {
    return { from: cleanFrom, to: cleanFrom, index: idx };
  }
  if (imgItem) {
    const lowerT = cleanTarget.toLowerCase();
    if (!(lowerT === "images" || lowerT.startsWith("images/") || lowerT === "gui" || lowerT.startsWith("gui/"))) {
      throw new Error(`이미지는 images/ 또는 gui/ 폴더로만 이동할 수 있습니다: ${cleanTarget}`);
    }
    const existing = new Set(idx.images.map((i) => i.rel_path));
    existing.delete(cleanFrom);
    const nextRel = uniqueBrowserRelPath(existing, cleanTarget, fileName);
    const { spec, tag, attrs } = deriveImageSpec(nextRel);
    const nextImages = idx.images
      .map((i) =>
        i.rel_path === cleanFrom
          ? { ...i, rel_path: nextRel, spec, tag, attrs, is_gui: nextRel.toLowerCase().startsWith("gui/") }
          : i,
      )
      .sort((a, b) => Number(a.is_gui) - Number(b.is_gui) || a.spec.localeCompare(b.spec));
    const asset_folders = deriveBrowserAssetFolders(nextImages, idx.audio, [
      ...(idx.asset_folders ?? []),
      cleanTarget,
    ]);
    session.index = { ...idx, images: nextImages, asset_folders };
    return { from: cleanFrom, to: nextRel, index: session.index };
  }
  const lowerT = cleanTarget.toLowerCase();
  if (!(cleanTarget === "" || lowerT === "audio" || lowerT.startsWith("audio/"))) {
    throw new Error(`오디오는 game/ 루트 또는 audio/ 폴더로만 이동할 수 있습니다: ${cleanTarget}`);
  }
  const existing = new Set(idx.audio.map((a) => a.rel_path));
  existing.delete(cleanFrom);
  const nextRel = uniqueBrowserRelPath(existing, cleanTarget, fileName);
  const stem = (nextRel.split("/").pop() ?? nextRel).replace(/\.[^.]+$/, "");
  const nextAudio = idx.audio
    .map((a) => (a.rel_path === cleanFrom ? { ...a, rel_path: nextRel, name: stem } : a))
    .sort((a, b) => a.rel_path.localeCompare(b.rel_path));
  const asset_folders = deriveBrowserAssetFolders(
    idx.images,
    nextAudio,
    cleanTarget ? [...(idx.asset_folders ?? []), cleanTarget] : idx.asset_folders,
  );
  session.index = { ...idx, audio: nextAudio, asset_folders };
  return { from: cleanFrom, to: nextRel, index: session.index };
}

export async function importBrowserFiles(
  projectRoot: string,
  files: File[],
  kind: "image" | "audio",
  targetSubdir: string,
): Promise<{ added: string[]; index: ProjectIndex }> {
  const session = browserSession(projectRoot);
  const idx = session.index;
  const added: string[] = [];

  if (kind === "image") {
    const existing = new Set(idx.images.map((i) => i.rel_path));
    const nextImages = [...idx.images];
    for (const file of files) {
      const rel = uniqueBrowserRelPath(existing, targetSubdir || "images", file.name);
      existing.add(rel);
      const url = registerBrowserObjectUrl(URL.createObjectURL(file));
      const { spec, tag, attrs } = deriveImageSpec(rel);
      nextImages.push({
        rel_path: rel,
        abs_path: url,
        spec,
        tag,
        attrs,
        explicit_def: false,
        is_gui: rel.toLowerCase().startsWith("gui/"),
      });
      added.push(rel);
    }
    nextImages.sort((a, b) => Number(a.is_gui) - Number(b.is_gui) || a.spec.localeCompare(b.spec));
    session.index = { ...idx, images: nextImages, asset_folders: deriveBrowserAssetFolders(nextImages, idx.audio, [...(idx.asset_folders ?? []), targetSubdir || 'images']) };
  } else {
    const existing = new Set(idx.audio.map((a) => a.rel_path));
    const nextAudio = [...idx.audio];
    for (const file of files) {
      const rel = uniqueBrowserRelPath(existing, targetSubdir || "audio", file.name);
      existing.add(rel);
      const url = registerBrowserObjectUrl(URL.createObjectURL(file));
      const base = rel.split("/").pop() ?? rel;
      const stem = base.replace(/\.[^.]+$/, "");
      nextAudio.push({ rel_path: rel, abs_path: url, name: stem });
      added.push(rel);
    }
    nextAudio.sort((a, b) => a.rel_path.localeCompare(b.rel_path));
    session.index = { ...idx, audio: nextAudio, asset_folders: deriveBrowserAssetFolders(idx.images, nextAudio, [...(idx.asset_folders ?? []), targetSubdir || 'audio']) };
  }

  return { added, index: session.index };
}

export async function parseScriptContent(content: string) {
  if (isTauri()) return invoke<ReturnType<typeof parseScript>>("parse_script_content", { content });
  return parseScript(content);
}

export async function applyBlockEdit(relPath: string, content: string, edit: BlockEditPatch): Promise<ScriptFilePayload> {
  if (isTauri()) return invoke<ScriptFilePayload>("apply_block_edit", { relPath, content, edit });
  const updated = applyEditPatch(content, edit);
  return { rel_path: relPath, content: updated, blocks: parseScript(updated) };
}

export async function computeSceneState(projectRoot: string, content: string, cursorLine: number): Promise<SceneState> {
  if (isTauri()) return invoke<SceneState>("compute_scene_state", { projectRoot, content, cursorLine });
  const session = browserSession(projectRoot);
  // Refresh characters live from current browser buffer
  const liveIndex: ProjectIndex = { ...session.index, characters: browserCharacters(session.files) };
  return evaluateSceneState(liveIndex, content, cursorLine);
}

export async function buildProjectGraph(projectRoot: string): Promise<FlowGraph> {
  if (isTauri()) return invoke<FlowGraph>("build_project_graph", { projectRoot });
  return buildFlowGraphFromFiles(Object.fromEntries(browserSession(projectRoot).files));
}

export async function getSettings(): Promise<EditorSettings> {
  if (isTauri()) return invoke<EditorSettings>("get_settings");
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

export async function saveSettings(settings: EditorSettings): Promise<EditorSettings> {
  if (isTauri()) return invoke<EditorSettings>("save_settings", { settings });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
  return settings;
}

export async function runRenpyProject(projectRoot: string, rustAccelOverride: boolean): Promise<void> {
  if (isTauri()) return invoke("run_renpy_project", { projectRoot, rustAccelOverride });
  throw new Error("브라우저 미리보기 모드에서는 외부 Ren'Py 실행기를 띄울 수 없습니다. Windows 데스크톱 앱(.exe)에서 실행해 주세요.");
}

export async function lintRenpyProject(projectRoot: string): Promise<void> {
  if (isTauri()) return invoke("lint_renpy_project", { projectRoot });
  throw new Error("브라우저 미리보기 모드에서는 Ren'Py Lint CLI를 실행할 수 없습니다. Windows 데스크톱 앱(.exe)에서 실행해 주세요.");
}

export async function stopRenpyProject(): Promise<void> {
  if (isTauri()) return invoke("stop_renpy_project");
}

export async function subscribeRunnerEvents(
  onLog: (stream: "stdout" | "stderr" | "system", line: string) => void,
  onExit: (code: number | null) => void,
): Promise<UnlistenFn[]> {
  if (!isTauri()) return [];
  const u1 = await listen<{ stream: "stdout" | "stderr" | "system"; line: string }>("renpy-log", (e) =>
    onLog(e.payload.stream, e.payload.line),
  );
  const u2 = await listen<{ code: number | null }>("renpy-exit", (e) => onExit(e.payload.code));
  return [u1, u2];
}

export async function checkEngine(settings: EditorSettings): Promise<string> {
  if (!isTauri()) return "데스크톱 앱에서 엔진 경로를 확인할 수 있습니다.";
  return invoke<string>("check_engine", { settings });
}

export async function pickDirectory(title: string): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await openDialog({ directory: true, multiple: false, title });
  return typeof selected === "string" ? selected : null;
}

export async function pickFontFile(): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await openDialog({
    directory: false,
    multiple: false,
    title: "프로젝트 기본 폰트 선택",
    filters: [{ name: "폰트 파일", extensions: ["ttf", "otf", "ttc"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSaveZipPath(defaultName: string): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await saveDialog({
    title: "프로젝트 소스 ZIP 저장 위치 선택",
    defaultPath: defaultName,
    filters: [{ name: "ZIP 아카이브", extensions: ["zip"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSdkPath(): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await openDialog({
    directory: true,
    multiple: false,
    title: "공식 Ren'Py SDK 폴더 선택 (renpy.py · launcher/ 포함)",
  });
  return typeof selected === "string" ? selected : null;
}

export async function createNewProject(
  options: NewProjectOptions,
  useSdkGenerateGui: boolean,
): Promise<ProjectIndex> {
  if (isTauri()) {
    return invoke<ProjectIndex>("create_new_project", { options, useSdkGenerateGui });
  }
  const files = generateBrowserStarterFiles(options);
  const fileMap = new Map(Object.entries(files));
  const base = options.folder_name.trim() || slugifyBuildName(options.game_title);
  // 같은 이름으로 다시 만들어도 이미 열려 있는 프로젝트를 덮어쓰지 않는다.
  let folder = base;
  for (let n = 2; browserSessions.has(`/browser-projects/${folder}`); n += 1) folder = `${base}_${n}`;
  const index: ProjectIndex = {
    root_path: `/browser-projects/${folder}`,
    game_path: `/browser-projects/${folder}/game`,
    name: options.game_title.trim() || folder,
    scripts: buildBrowserScriptSummaries(fileMap),
    images: [],
    audio: [],
    asset_folders: ["images", "audio"],
    characters: extractCharactersFromFiles(files),
  };
  browserSessions.set(index.root_path, { files: fileMap, meta: new Map(), encodingWarnings: new Map(), index });
  return index;
}

export async function readProjectBuildConfig(projectRoot: string): Promise<ProjectBuildConfig> {
  if (isTauri()) return invoke<ProjectBuildConfig>("read_project_build_config", { projectRoot });
  const { files, index } = browserSession(projectRoot);
  const optText = files.get("options.rpy") ?? "";
  const guiText = files.get("gui.rpy") ?? "";
  const hasStart = Array.from(files.entries())
    .filter(([k]) => !k.startsWith("tl/"))
    .some(([, body]) => /^\s*label\s+start\s*:/m.test(body));
  return parseOptionsAndGui(
    optText,
    guiText,
    index.name,
    hasStart,
    files.has("options.rpy"),
    files.has("gui.rpy"),
    false,
  );
}

export async function saveProjectBuildConfig(
  projectRoot: string,
  config: ProjectBuildConfig,
): Promise<ProjectBuildConfig> {
  if (isTauri()) {
    return invoke<ProjectBuildConfig>("save_project_build_config", { projectRoot, config });
  }
  const session = browserSession(projectRoot);
  const optText = session.files.get("options.rpy") ?? "";
  const guiText = session.files.get("gui.rpy") ?? "";
  const patched = patchOptionsAndGui(optText, guiText, config);
  writeBrowserFile(session, "options.rpy", patched.optionsText);
  if (session.files.has("gui.rpy")) writeBrowserFile(session, "gui.rpy", patched.guiText);
  refreshBrowserIndex(session);
  return readProjectBuildConfig(projectRoot);
}

export async function inspectExportSdk(sdkPathOverride?: string | null): Promise<SdkExportCapabilities> {
  if (isTauri()) {
    return invoke<SdkExportCapabilities>("inspect_export_sdk", {
      sdkPathOverride: sdkPathOverride ?? null,
    });
  }
  return {
    sdk_root: null,
    cli_executable: null,
    can_distribute_desktop: false,
    has_web_support: false,
    has_android_support: false,
    summary:
      "브라우저 미리보기 모드에서는 로컬 Ren'Py SDK를 감지할 수 없습니다. Windows 데스크톱 앱(.exe)에서 배포판(Windows/macOS/Linux/웹/Android)을 빌드해 주세요.",
  };
}

export async function exportRenpyGame(request: ExportGameRequest): Promise<void> {
  if (isTauri()) return invoke("export_renpy_game", { request });
  throw new Error("브라우저 미리보기 모드에서는 SDK 배포판 빌드를 실행할 수 없습니다. Windows 데스크톱 앱(.exe)에서 실행해 주세요.");
}

export async function exportProjectZip(
  projectRoot: string,
  destZipPath: string,
  includeRpyc: boolean,
): Promise<ZipExportResult> {
  if (isTauri()) {
    return invoke<ZipExportResult>("export_project_zip", { projectRoot, destZipPath, includeRpyc });
  }
  const session = browserSession(projectRoot);
  const prefix = session.index.name ? slugifyBuildName(session.index.name) : "renpy_project";
  const entries: { path: string; content: string | Uint8Array }[] = Array.from(session.files.entries()).map(
    ([rel, content]) => ({ path: `${prefix}/game/${rel}`, content }),
  );
  const skipped: string[] = [];
  for (const asset of [...session.index.images, ...session.index.audio]) {
    try {
      const res = await fetch(assetUrl(asset.abs_path) ?? "");
      if (!res.ok) throw new Error(String(res.status));
      entries.push({
        path: `${prefix}/game/${asset.rel_path}`,
        content: new Uint8Array(await res.arrayBuffer()),
      });
    } catch {
      skipped.push(asset.rel_path);
    }
  }
  const {listDrafts,parseDraft}=await import("./drafts");
  for (const group of ["designs","asset-edits"] as const) {
    for (const content of await listDrafts(projectRoot, group)) {
      const {id}=parseDraft(content);
      entries.push({path:prefix+"/.renpy-studio/"+group+"/"+id+".json",content});
    }
  }
  const blob = buildZipBlob(entries);
  const fileName = destZipPath.trim() || `${prefix}-source.zip`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return {
    output_path: fileName,
    file_count: entries.length,
    size_bytes: blob.size,
    ...(skipped.length > 0 ? { skipped_files: skipped } : {}),
  };
}

export async function listExportArtifacts(destDir: string): Promise<ExportArtifactEntry[]> {
  if (!isTauri()) return [];
  return invoke<ExportArtifactEntry[]>("list_export_artifacts", { destDir });
}

export async function openPathInExplorer(path: string): Promise<void> {
  if (!isTauri()) return;
  return invoke("open_path_in_explorer", { path });
}

export async function subscribeExportDone(
  onDone: (ev: ExportDoneEvent) => void,
): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  return listen<ExportDoneEvent>("renpy-export-done", (e) => onDone(e.payload));
}

// ---------------------------------------------------------------------------
// GUI Design Studio API (Tauri IPC + Browser Preview Fallbacks)
// ---------------------------------------------------------------------------

const BROWSER_GUI_BACKUP_KEY_PREFIX = "renpy-studio-gui-backup:";
const BROWSER_GUI_DESIGN_KEY_PREFIX = "renpy-studio-gui-design:";
const browserFontList = new Map<string, string[]>();

interface BrowserGuiBackup {
  guiRpy: string | null;
  stylesRpy: string | null;
  images: Record<string, string | null>;
  /** 아직 덮어쓴 적이 없으면 false (예전 백업에는 없으며, 그때는 덮어쓴 것으로 본다) */
  guiRpyPatched?: boolean;
  stylesWritten?: boolean;
}

function browserGuiKey(prefix: string, root: string): string {
  return `${prefix}${root}`;
}

function extractGuiInitFromText(text: string): [number, number] {
  const m = text.match(/gui\.init\(\s*(\d+)\s*,\s*(\d+)\s*\)/);
  if (m) {
    const w = Number(m[1]);
    const h = Number(m[2]);
    if (w >= 320 && h >= 240) return [w, h];
  }
  return [1280, 720];
}

export async function readProjectGuiDesign(projectRoot: string): Promise<GuiDesignLoadResult> {
  if (isTauri()) {
    return invoke<GuiDesignLoadResult>("read_project_gui_design", { projectRoot });
  }
  const guiRpy = browserSession(projectRoot).files.get("gui.rpy") ?? "";
  const [w, h] = extractGuiInitFromText(guiRpy);
  let savedDesignJson: string | null = null;
  let hasBackup = false;
  try {
    savedDesignJson = localStorage.getItem(browserGuiKey(BROWSER_GUI_DESIGN_KEY_PREFIX, projectRoot));
    hasBackup = Boolean(localStorage.getItem(browserGuiKey(BROWSER_GUI_BACKUP_KEY_PREFIX, projectRoot)));
  } catch {
    // ignore storage errors
  }
  const fonts = browserFontList.get(projectRoot) ?? [];
  return {
    project_root: projectRoot,
    gui_rpy_content: guiRpy,
    saved_design_json: savedDesignJson,
    fonts,
    has_backup: hasBackup,
    resolution_width: w,
    resolution_height: h,
  };
}

export async function applyProjectGuiDesign(
  projectRoot: string,
  request: ApplyGuiDesignRequest,
): Promise<ApplyGuiDesignResult> {
  if (isTauri()) {
    return invoke<ApplyGuiDesignResult>("apply_project_gui_design", { projectRoot, request });
  }

  const session = browserSession(projectRoot);
  let backupCreated = false;
  const backupKey = browserGuiKey(BROWSER_GUI_BACKUP_KEY_PREFIX, projectRoot);
  const warnings: string[] = [];
  try {
    const previous = localStorage.getItem(backupKey);
    const backup: BrowserGuiBackup = previous ? JSON.parse(previous) : {
      guiRpy: session.files.get("gui.rpy") ?? null,
      stylesRpy: session.files.get("gui_studio_styles.rpy") ?? null,
      images: {},
      guiRpyPatched: false,
      stylesWritten: false,
    };
    // Until a file is first overwritten its backup follows the user's own edits.
    if (request.patch_gui_rpy && backup.guiRpyPatched === false) {
      backup.guiRpy = session.files.get("gui.rpy") ?? null;
      backup.guiRpyPatched = true;
    }
    if (request.write_styles_rpy && request.styles_rpy_content && backup.stylesWritten === false) {
      backup.stylesRpy = session.files.get("gui_studio_styles.rpy") ?? null;
      backup.stylesWritten = true;
    }
    // A project can apply only code first, then include images in a later pass.
    if (request.write_png_assets) {
      for (const p of request.png_assets) {
        if (Object.hasOwn(backup.images, p.rel_path)) continue;
        const existing = session.index.images.find(i => i.rel_path === p.rel_path);
        backup.images[p.rel_path] = existing?.abs_path ?? null;
      }
    }
    localStorage.setItem(backupKey, JSON.stringify(backup));
    backupCreated = !previous;
  } catch {
    throw new Error("원본을 백업하지 못했습니다. 브라우저 저장 공간과 권한을 확인하세요.");
  }
  try {
    localStorage.setItem(browserGuiKey(BROWSER_GUI_DESIGN_KEY_PREFIX, projectRoot), request.design_json);
  } catch {
    warnings.push("브라우저에 디자인을 저장하지 못했습니다. 새로고침 전에 JSON 파일로 내보내세요.");
  }

  const updatedFiles: string[] = [];
  if (request.patch_gui_rpy && session.files.has("gui.rpy")) {
    const nextGui = patchRpyDefines(session.files.get("gui.rpy") ?? "", request.gui_rpy_defines);
    writeBrowserFile(session, "gui.rpy", nextGui);
    updatedFiles.push("game/gui.rpy");
  }
  if (request.write_styles_rpy && request.styles_rpy_content) {
    writeBrowserFile(session, "gui_studio_styles.rpy", request.styles_rpy_content);
    updatedFiles.push("game/gui_studio_styles.rpy");
  }

  let pngCount = 0;
  if (request.write_png_assets) {
    const nextImages = [...session.index.images];
    for (const asset of request.png_assets) {
      const dataUrl = asset.base64_png.startsWith("data:")
        ? asset.base64_png
        : `data:image/png;base64,${asset.base64_png}`;
      const existingIdx = nextImages.findIndex((i) => i.rel_path === asset.rel_path);
      if (existingIdx >= 0) {
        revokeBrowserObjectUrl(nextImages[existingIdx].abs_path);
        nextImages[existingIdx] = { ...nextImages[existingIdx], abs_path: dataUrl };
      } else {
        const { spec, tag, attrs } = deriveImageSpec(asset.rel_path);
        nextImages.push({
          rel_path: asset.rel_path,
          abs_path: dataUrl,
          spec,
          tag,
          attrs,
          explicit_def: false,
          is_gui: true,
        });
      }
      updatedFiles.push(`game/${asset.rel_path}`);
      pngCount += 1;
    }
    session.index = { ...session.index, images: nextImages };
  }
  refreshBrowserIndex(session);
  return {
    backup_created: backupCreated,
    updated_files: updatedFiles,
    png_count: pngCount,
    warnings,
  };
}

export async function restoreProjectGuiBackup(projectRoot: string): Promise<string[]> {
  if (isTauri()) {
    return invoke<string[]>("restore_project_gui_backup", { projectRoot });
  }
  const backupKey = browserGuiKey(BROWSER_GUI_BACKUP_KEY_PREFIX, projectRoot);
  const raw = localStorage.getItem(backupKey);
  if (!raw) throw new Error("복원할 원본 GUI 백업이 없습니다.");
  const session = browserSession(projectRoot);
  const bak = JSON.parse(raw) as BrowserGuiBackup;
  const restored: string[] = [];
  if (bak.guiRpyPatched !== false && bak.guiRpy !== null) {
    writeBrowserFile(session, "gui.rpy", bak.guiRpy);
    restored.push("game/gui.rpy");
  }
  if (bak.stylesWritten === false) {
    // never overwritten, so there is nothing to undo
  } else if (bak.stylesRpy !== null) {
    writeBrowserFile(session, "gui_studio_styles.rpy", bak.stylesRpy);
    restored.push("game/gui_studio_styles.rpy");
  } else if (session.files.delete("gui_studio_styles.rpy")) {
    session.meta.delete("gui_studio_styles.rpy");
    restored.push("game/gui_studio_styles.rpy (삭제)");
  }
  let nextImages = [...session.index.images];
  for (const [rel, origUrl] of Object.entries(bak.images)) {
    if (origUrl === null) {
      for (const img of nextImages) {
        if (img.rel_path === rel) revokeBrowserObjectUrl(img.abs_path);
      }
      nextImages = nextImages.filter((i) => i.rel_path !== rel);
    } else {
      const idx = nextImages.findIndex((i) => i.rel_path === rel);
      if (idx >= 0) {
        revokeBrowserObjectUrl(nextImages[idx].abs_path);
        nextImages[idx] = { ...nextImages[idx], abs_path: origUrl };
      }
    }
    restored.push(`game/${rel}`);
  }
  session.index = { ...session.index, images: nextImages };
  localStorage.removeItem(backupKey);
  localStorage.removeItem(browserGuiKey(BROWSER_GUI_DESIGN_KEY_PREFIX, projectRoot));
  refreshBrowserIndex(session);
  return restored;
}

export async function importProjectFont(projectRoot: string, sourcePath: string): Promise<string> {
  if (isTauri()) {
    return invoke<string>("import_project_font", { projectRoot, sourcePath });
  }
  const rel = `fonts/${sourcePath.split(/[\\/]/).pop() || "custom.ttf"}`;
  const list = browserFontList.get(projectRoot) ?? [];
  if (!list.includes(rel)) browserFontList.set(projectRoot, [...list, rel]);
  return rel;
}

export async function pickImageOrSvgFiles(multiple = true): Promise<string[]> {
  if (!isTauri()) return [];
  const selected = await openDialog({
    directory: false,
    multiple,
    title: "GUI 이미지 / SVG 파일 선택",
    filters: [{ name: "이미지 / SVG", extensions: ["png", "jpg", "jpeg", "webp", "svg"] }],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function writeBinaryFile(destPath: string, base64Data: string): Promise<number> {
  if (isTauri()) {
    return invoke<number>("write_binary_file", { destPath, base64Data });
  }
  return 0;
}

export async function downloadBlobOrSave(
  blob: Blob,
  defaultFileName: string,
  filterName: string,
  extensions: string[],
): Promise<string | null> {
  if (isTauri() && !isMobileRuntime()) {
    const dest = await saveDialog({
      title: `${filterName} 저장`,
      defaultPath: defaultFileName,
      filters: [{ name: filterName, extensions }],
    });
    if (!dest) return null;
    const buf = new Uint8Array(await blob.arrayBuffer());
    await writeBinaryFile(dest, bytesToBase64(buf));
    return dest;
  }
  triggerBlobDownload(blob, defaultFileName);
  return defaultFileName;
}

// ---------------------------------------------------------------------------
// Managed Project Hub & Mobile Byte-Based Import/Export Helpers
// ---------------------------------------------------------------------------

export async function listManagedProjects(): Promise<ManagedProjectInfo[]> {
  if (isTauri()) {
    return invoke<ManagedProjectInfo[]>("list_managed_projects");
  }
  return Array.from(browserSessions.values(), ({ index }) => ({
    name: index.name,
    folder_name: index.root_path.split("/").filter(Boolean).pop() || "sample-project",
    root_path: index.root_path,
    script_count: index.scripts.length,
    image_count: index.images.filter((i) => !i.is_gui).length,
    audio_count: index.audio.length,
    updated_epoch: Math.floor(Date.now() / 1000),
  }));
}

export async function importProjectZipFile(file: File): Promise<ProjectIndex> {
  if (!isTauri()) {
    throw new Error("브라우저 미리보기 모드에서는 ZIP 프로젝트 가져오기를 지원하지 않습니다. 태블릿 APK 또는 Windows 데스크톱 앱에서 이용해 주세요.");
  }
  const base64Zip = await fileToBase64(file);
  return invoke<ProjectIndex>("import_project_zip", {
    archiveName: file.name,
    base64Zip,
  });
}

export async function deleteManagedProject(projectRoot: string): Promise<void> {
  if (!isTauri()) {
    throw new Error("브라우저 미리보기 세션에서는 프로젝트를 삭제할 수 없습니다.");
  }
  return invoke("delete_managed_project", { projectRoot });
}

export async function exportProjectZipDownload(
  projectRoot: string,
  defaultFileName: string,
  includeRpyc: boolean,
): Promise<ZipExportResult> {
  if (isTauri() && isMobileRuntime()) {
    const res = await invoke<ZipBase64ExportResult>("export_project_zip_base64", {
      projectRoot,
      includeRpyc,
    });
    const blob = base64ToBlob(res.base64_zip, "application/zip");
    const fileName = defaultFileName.trim() || res.file_name;
    triggerBlobDownload(blob, fileName);
    return {
      output_path: fileName,
      file_count: res.file_count,
      size_bytes: res.size_bytes,
      sensitive_files: res.sensitive_files,
      skipped_links: res.skipped_links,
      warnings: res.warnings,
      unverified: true,
    };
  }
  if (isTauri()) {
    const picked = await pickSaveZipPath(defaultFileName);
    if (!picked) {
      throw new Error("__CANCELLED__");
    }
    return exportProjectZip(projectRoot, picked, includeRpyc);
  }
  return exportProjectZip(projectRoot, defaultFileName, includeRpyc);
}

export async function importAssetFilesFromBlobs(
  projectRoot: string,
  kind: "image" | "audio",
  targetSubdir: string,
  files: File[],
): Promise<{ added: string[]; index: ProjectIndex }> {
  if (isTauri()) {
    const encoded = await Promise.all(
      files.map(async (f) => ({
        file_name: f.name,
        base64_data: await fileToBase64(f),
      })),
    );
    return invoke<{ added: string[]; index: ProjectIndex }>("import_asset_bytes", {
      projectRoot,
      targetSubdir,
      files: encoded,
    });
  }
  return importBrowserFiles(projectRoot, files, kind, targetSubdir);
}

export async function importProjectFontFile(projectRoot: string, file: File): Promise<string> {
  if (isTauri()) {
    const base64Data = await fileToBase64(file);
    return invoke<string>("import_font_bytes", {
      projectRoot,
      fileName: file.name,
      base64Data,
    });
  }
  return importProjectFont(projectRoot, file.name);
}


