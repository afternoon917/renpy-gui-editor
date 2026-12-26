import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  buildZipBlob,
  generateBrowserStarterFiles,
  parseOptionsAndGui,
  patchOptionsAndGui,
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
  BlockEditPatch,
  EditorSettings,
  ExportArtifactEntry,
  ExportDoneEvent,
  ExportGameRequest,
  FlowGraph,
  NewProjectOptions,
  ProjectBuildConfig,
  ProjectIndex,
  SceneState,
  ScriptFilePayload,
  ScriptSummary,
  SdkExportCapabilities,
  ZipExportResult,
} from "./types";

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// Browser preview in-memory virtual FS backed by public/sample-project/
const browserFiles = new Map<string, string>();
let browserIndex: ProjectIndex | null = null;
const SETTINGS_KEY = "renpy-studio-settings-v1";

const DEFAULT_SETTINGS: EditorSettings = {
  engine_mode: "rust_loader",
  rust_loader_dir: "",
  python_exe: "",
  sdk_exe_path: "",
  rust_accel_enabled: true,
  rpyc_prefetch_enabled: true,
};

export function assetUrl(absOrRelPath: string | null | undefined, _gamePath?: string): string | null {
  if (!absOrRelPath) return null;
  if (absOrRelPath.startsWith("blob:") || absOrRelPath.startsWith("data:")) {
    return absOrRelPath;
  }
  if (isTauri()) {
    return convertFileSrc(absOrRelPath);
  }
  // Browser fallback serves mirrored sample project from /sample-project/game/...
  if (absOrRelPath.startsWith("/sample-project/")) return encodeURI(absOrRelPath);
  return encodeURI(`/sample-project/game/${absOrRelPath.replace(/^\/+/, "")}`);
}

function buildBrowserScriptSummaries(): ScriptSummary[] {
  const scripts: ScriptSummary[] = [];
  for (const [rel, text] of browserFiles.entries()) {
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

function refreshBrowserIndex(): ProjectIndex | null {
  if (!browserIndex) return null;
  const nonTl = Object.fromEntries(Array.from(browserFiles.entries()).filter(([k]) => !k.startsWith("tl/")));
  browserIndex = {
    ...browserIndex,
    scripts: buildBrowserScriptSummaries(),
    characters: extractCharactersFromFiles(nonTl),
  };
  return browserIndex;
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

async function loadBrowserSampleProject(): Promise<ProjectIndex> {
  const manifestRes = await fetch("/sample-project/manifest.json");
  if (!manifestRes.ok) throw new Error("샘플 프로젝트 manifest.json을 불러올 수 없습니다.");
  const manifest: { name: string; scripts: string[]; images: string[]; audio: string[] } = await manifestRes.json();

  browserFiles.clear();
  for (const rel of manifest.scripts) {
    const res = await fetch(`/sample-project/game/${rel}`);
    const text = res.ok ? await res.text() : "";
    browserFiles.set(rel, text);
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
      is_gui: rel.startsWith("gui/"),
    };
  });

  const audio = manifest.audio.map((rel) => ({
    rel_path: rel,
    abs_path: `/sample-project/game/${rel}`,
    name: rel.split("/").pop()?.replace(/\.[^.]+$/, "") ?? rel,
  }));

  const characters = extractCharactersFromFiles(
    Object.fromEntries(Array.from(browserFiles.entries()).filter(([k]) => !k.startsWith("tl/"))),
  );
  browserIndex = {
    root_path: "/sample-project",
    game_path: "/sample-project/game",
    name: manifest.name || "The Question (Ren'Py 공식 예제)",
    scripts: buildBrowserScriptSummaries(),
    images,
    audio,
    characters,
  };
  return browserIndex;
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
  if (browserIndex && path === browserIndex.root_path) {
    return refreshBrowserIndex() ?? browserIndex;
  }
  return loadBrowserSampleProject();
}

export async function openSampleProject(): Promise<ProjectIndex> {
  if (isTauri()) return invoke<ProjectIndex>("open_sample_project");
  return loadBrowserSampleProject();
}

export async function readScriptFile(projectRoot: string, relPath: string): Promise<ScriptFilePayload> {
  if (isTauri()) return invoke<ScriptFilePayload>("read_script_file", { projectRoot, relPath });
  const content = browserFiles.get(relPath) ?? "";
  return { rel_path: relPath, content, blocks: parseScript(content) };
}

export async function saveScriptFile(projectRoot: string, relPath: string, content: string): Promise<ScriptFilePayload> {
  if (isTauri()) return invoke<ScriptFilePayload>("save_script_file", { projectRoot, relPath, content });
  browserFiles.set(relPath, content);
  refreshBrowserIndex();
  return { rel_path: relPath, content, blocks: parseScript(content) };
}

export async function createScriptFile(projectRoot: string, relPath: string, content: string): Promise<ScriptFilePayload> {
  if (isTauri()) return invoke<ScriptFilePayload>("create_script_file", { projectRoot, relPath, content });
  const cleanRel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const normalized = cleanRel.toLowerCase().endsWith(".rpy") ? cleanRel : `${cleanRel}.rpy`;
  if (browserFiles.has(normalized)) {
    throw new Error(`이미 존재하는 파일입니다: ${normalized}`);
  }
  browserFiles.set(normalized, content);
  refreshBrowserIndex();
  return { rel_path: normalized, content, blocks: parseScript(content) };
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

export async function importBrowserFiles(
  files: File[],
  kind: "image" | "audio",
  targetSubdir: string,
): Promise<{ added: string[]; index: ProjectIndex }> {
  if (!browserIndex) await loadBrowserSampleProject();
  const idx = browserIndex!;
  const added: string[] = [];

  if (kind === "image") {
    const existing = new Set(idx.images.map((i) => i.rel_path));
    const nextImages = [...idx.images];
    for (const file of files) {
      const rel = uniqueBrowserRelPath(existing, targetSubdir || "images", file.name);
      existing.add(rel);
      const url = URL.createObjectURL(file);
      const { spec, tag, attrs } = deriveImageSpec(rel);
      nextImages.push({
        rel_path: rel,
        abs_path: url,
        spec,
        tag,
        attrs,
        explicit_def: false,
        is_gui: rel.startsWith("gui/"),
      });
      added.push(rel);
    }
    nextImages.sort((a, b) => Number(a.is_gui) - Number(b.is_gui) || a.spec.localeCompare(b.spec));
    browserIndex = { ...idx, images: nextImages };
  } else {
    const existing = new Set(idx.audio.map((a) => a.rel_path));
    const nextAudio = [...idx.audio];
    for (const file of files) {
      const rel = uniqueBrowserRelPath(existing, targetSubdir || "audio", file.name);
      existing.add(rel);
      const url = URL.createObjectURL(file);
      const base = rel.split("/").pop() ?? rel;
      const stem = base.replace(/\.[^.]+$/, "");
      nextAudio.push({ rel_path: rel, abs_path: url, name: stem });
      added.push(rel);
    }
    nextAudio.sort((a, b) => a.rel_path.localeCompare(b.rel_path));
    browserIndex = { ...idx, audio: nextAudio };
  }

  return { added, index: browserIndex! };
}

export async function parseScriptContent(content: string) {
  if (isTauri()) return invoke<ReturnType<typeof parseScript>>("parse_script_content", { content });
  return parseScript(content);
}

export async function applyBlockEdit(relPath: string, content: string, edit: BlockEditPatch): Promise<ScriptFilePayload> {
  if (isTauri()) return invoke<ScriptFilePayload>("apply_block_edit", { relPath, content, edit });
  const updated = applyEditPatch(content, edit);
  browserFiles.set(relPath, updated);
  return { rel_path: relPath, content: updated, blocks: parseScript(updated) };
}

export async function computeSceneState(projectRoot: string, content: string, cursorLine: number): Promise<SceneState> {
  if (isTauri()) return invoke<SceneState>("compute_scene_state", { projectRoot, content, cursorLine });
  if (!browserIndex) await loadBrowserSampleProject();
  const idx = browserIndex!;
  // Refresh characters live from current browser buffer
  const liveIndex: ProjectIndex = {
    ...idx,
    characters: extractCharactersFromFiles(
      Object.fromEntries(Array.from(browserFiles.entries()).filter(([k]) => !k.startsWith("tl/"))),
    ),
  };
  return evaluateSceneState(liveIndex, content, cursorLine);
}

export async function buildProjectGraph(projectRoot: string): Promise<FlowGraph> {
  if (isTauri()) return invoke<FlowGraph>("build_project_graph", { projectRoot });
  return buildFlowGraphFromFiles(Object.fromEntries(browserFiles));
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
    filters: [{ name: "폰트 파일", extensions: ["ttf", "otf", "ttc", "woff", "woff2"] }],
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
  browserFiles.clear();
  for (const [rel, body] of Object.entries(files)) {
    browserFiles.set(rel, body);
  }
  const folder = options.folder_name.trim() || slugifyBuildName(options.game_title);
  browserIndex = {
    root_path: `/browser-projects/${folder}`,
    game_path: `/browser-projects/${folder}/game`,
    name: options.game_title.trim() || folder,
    scripts: buildBrowserScriptSummaries(),
    images: [],
    audio: [],
    characters: extractCharactersFromFiles(files),
  };
  return browserIndex;
}

export async function readProjectBuildConfig(projectRoot: string): Promise<ProjectBuildConfig> {
  if (isTauri()) return invoke<ProjectBuildConfig>("read_project_build_config", { projectRoot });
  const optText = browserFiles.get("options.rpy") ?? "";
  const guiText = browserFiles.get("gui.rpy") ?? "";
  const hasStart = Array.from(browserFiles.entries())
    .filter(([k]) => !k.startsWith("tl/"))
    .some(([, body]) => /^\s*label\s+start\s*:/m.test(body));
  return parseOptionsAndGui(
    optText,
    guiText,
    browserIndex?.name ?? "My Game",
    hasStart,
    browserFiles.has("options.rpy"),
    browserFiles.has("gui.rpy"),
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
  const optText = browserFiles.get("options.rpy") ?? "";
  const guiText = browserFiles.get("gui.rpy") ?? "";
  const patched = patchOptionsAndGui(optText, guiText, config);
  browserFiles.set("options.rpy", patched.optionsText);
  if (browserFiles.has("gui.rpy")) browserFiles.set("gui.rpy", patched.guiText);
  refreshBrowserIndex();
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
  const prefix = browserIndex?.name ? slugifyBuildName(browserIndex.name) : "renpy_project";
  const entries = Array.from(browserFiles.entries()).map(([rel, content]) => ({
    path: `${prefix}/game/${rel}`,
    content,
  }));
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
