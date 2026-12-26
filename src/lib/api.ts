import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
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
  FlowGraph,
  ProjectIndex,
  SceneState,
  ScriptFilePayload,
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
  if (isTauri()) {
    return convertFileSrc(absOrRelPath);
  }
  // Browser fallback serves mirrored sample project from /sample-project/game/...
  if (absOrRelPath.startsWith("/sample-project/")) return encodeURI(absOrRelPath);
  return encodeURI(`/sample-project/game/${absOrRelPath.replace(/^\/+/, "")}`);
}

async function loadBrowserSampleProject(): Promise<ProjectIndex> {
  const manifestRes = await fetch("/sample-project/manifest.json");
  if (!manifestRes.ok) throw new Error("샘플 프로젝트 manifest.json을 불러올 수 없습니다.");
  const manifest: { name: string; scripts: string[]; images: string[]; audio: string[] } = await manifestRes.json();

  browserFiles.clear();
  const scripts = [];
  for (const rel of manifest.scripts) {
    const res = await fetch(`/sample-project/game/${rel}`);
    const text = res.ok ? await res.text() : "";
    browserFiles.set(rel, text);
    const blocks = parseScript(text);
    const labels = blocks
      .filter((b) => b.kind.type === "label")
      .map((b) => ({ name: b.kind.type === "label" ? b.kind.name : "", line: b.start_line }));
    scripts.push({ rel_path: rel, labels });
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
    scripts,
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

export async function openProject(path: string): Promise<ProjectIndex> {
  if (isTauri()) return invoke<ProjectIndex>("open_project", { path });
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
  if (browserIndex) {
    browserIndex = {
      ...browserIndex,
      characters: extractCharactersFromFiles(Object.fromEntries(browserFiles)),
    };
  }
  return { rel_path: relPath, content, blocks: parseScript(content) };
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
    characters: extractCharactersFromFiles(Object.fromEntries(browserFiles)),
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
