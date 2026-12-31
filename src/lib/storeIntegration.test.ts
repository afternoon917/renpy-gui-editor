import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeNewFolderPath } from "./assetFolders";
import { newDraft, parseDraft } from "./drafts";
import { getGuiPreset, hydrateGuiSpecFromRpy, serializeGuiCss } from "./guiDesign";
import { defineMap, mergeExternalGuiEdits } from "./guiExternalEdits";
import { parseScript } from "./renpyParser";
import type { ExportGameRequest, ProjectIndex } from "./types";
import { useEditorStore } from "../store/editorStore";

const backend = {
  openProject: vi.fn(),
  saveSettings: vi.fn(),
  exportRenpyGame: vi.fn(),
};
let guiLoad = { gui: "", saved: null as string | null };

vi.mock("./api", async () => ({
  ...(await vi.importActual<typeof import("./api")>("./api")),
  openProject: (path: string) => backend.openProject(path),
  saveSettings: (s: unknown) => backend.saveSettings(s),
  exportRenpyGame: (r: unknown) => backend.exportRenpyGame(r),
  computeSceneState: async () => null,
  readProjectGuiDesign: async (root: string) => ({
    project_root: root,
    gui_rpy_content: guiLoad.gui,
    saved_design_json: guiLoad.saved,
    fonts: [],
    has_backup: false,
    resolution_width: 1280,
    resolution_height: 720,
  }),
}));

const index = (name: string): ProjectIndex =>
  ({ root_path: "/p", name, scripts: [], images: [], audio: [], characters: [], asset_folders: [] }) as unknown as ProjectIndex;

beforeEach(() => {
  vi.clearAllMocks();
  guiLoad = { gui: "", saved: null };
  useEditorStore.setState({ projectIndex: index("first"), running: false, statusMessage: null, activeFile: null });
});

describe("store results that arrive late or fail", () => {
  it("rescans instead of overwriting an index that changed meanwhile", async () => {
    const answers: ((idx: ProjectIndex) => void)[] = [];
    backend.openProject.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const done = useEditorStore.getState().refreshProjectIndex();
    useEditorStore.setState({ projectIndex: index("after import") });
    answers[0](index("stale"));
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(useEditorStore.getState().projectIndex?.name).toBe("after import");
    answers[1](index("fresh"));
    await done;
    expect(useEditorStore.getState().projectIndex?.name).toBe("fresh");
  });

  it("keeps the newest of two overlapping scans", async () => {
    const answers: ((idx: ProjectIndex) => void)[] = [];
    backend.openProject.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const older = useEditorStore.getState().refreshProjectIndex();
    const newer = useEditorStore.getState().refreshProjectIndex();
    answers[1](index("newer"));
    await newer;
    answers[0](index("older"));
    await older;
    expect(useEditorStore.getState().projectIndex?.name).toBe("newer");
  });

  it("reports settings that could not be written", async () => {
    backend.saveSettings.mockRejectedValue(new Error("디스크 가득 참"));
    await expect(useEditorStore.getState().toggleRustAccel()).resolves.toBeUndefined();
    expect(useEditorStore.getState().statusMessage).toContain("디스크 가득 참");
    await expect(useEditorStore.getState().updateSettings(useEditorStore.getState().settings)).rejects.toThrow();
  });

  it("keeps a running game stoppable when an export request is refused", async () => {
    backend.exportRenpyGame.mockRejectedValue(new Error("잘못된 폴더"));
    const start = () => useEditorStore.getState().startExportBuild({ destination_dir: "x" } as ExportGameRequest, false);
    useEditorStore.setState({ running: true });
    await start();
    expect(useEditorStore.getState().running).toBe(true);
    useEditorStore.setState({ running: false });
    await start();
    expect(useEditorStore.getState().running).toBe(false);
  });
});

it("puts the caret on a moved block that left a pass line behind", async () => {
  const content = ["label start:", "    if ready:", '        e "only"', '    e "tail"', "    return", ""].join("\n");
  useEditorStore.setState({
    activeFile: "script.rpy", content, savedContent: content, blocks: parseScript(content), encodingWarning: null, dirty: false,
  });
  const ok = await useEditorStore.getState().applyEdit({ op: "move", src_start: 3, src_end: 3, target_after_line: 4 }, 4);
  expect(ok).toBe(true);
  const s = useEditorStore.getState();
  expect(s.content.split("\n")[s.cursorLine - 1].trim()).toBe('e "only"');
});

describe("gui.rpy values", () => {
  it("prefers the freshly read file over the copy inside a saved design", async () => {
    const old = hydrateGuiSpecFromRpy("define gui.frame_borders = Borders(1, 2, 3, 4)\n");
    guiLoad = { gui: "define gui.frame_borders = Borders(9, 8, 7, 6)\n", saved: JSON.stringify(old) };
    await useEditorStore.getState().loadProjectGuiDesign();
    expect(defineMap(useEditorStore.getState().activeGuiDesign!)["gui.frame_borders"]).toBe("Borders(9, 8, 7, 6)");
  });

  it("reads the definition in effect, including values over several lines", () => {
    const spec = hydrateGuiSpecFromRpy(
      "define gui.text_size = 20\ndefine gui.text_size = 31 # 최종\ndefine gui.frame_borders = Borders(\n    9, 8,\n    7, 6)\n",
    );
    expect(spec.typography.textSize).toBe(31);
    expect(defineMap(spec)["gui.frame_borders"].replace(/\s/g, "")).toBe("Borders(9,8,7,6)");
  });

  it("notices an override appended below the applied line", () => {
    const spec = getGuiPreset("renpy-default");
    const applied = defineMap(spec);
    const res = mergeExternalGuiEdits(spec, `define gui.text_size = ${applied["gui.text_size"]}\ndefine gui.text_size = 41\n`, applied);
    expect(res.spec.typography.textSize).toBe(41);
  });
});

it("cleans a draft's spec while loading it", () => {
  const spec = getGuiPreset("renpy-default");
  const draft = newDraft("a", { kind: "gui", spec, css: serializeGuiCss(spec) });
  const raw = JSON.parse(JSON.stringify(draft));
  raw.data.spec.typography.textSize = "큼";
  raw.data.spec.slotOverrides.textbox = { mode: "image", imageDataUrl: "https://example.com/a.png" };
  raw.data.spec.sourceDefines = { "gui.text_size": { rhs: "22", auto: "22" }, "gui.name_text_size": { rhs: 3 } };
  const data = parseDraft(JSON.stringify(raw)).data;
  if (data.kind !== "gui") throw new Error("gui draft expected");
  expect(data.spec.typography.textSize).toBe(spec.typography.textSize);
  expect(data.spec.slotOverrides.textbox?.imageDataUrl).toBeUndefined();
  expect(data.spec.sourceDefines).toEqual({ "gui.text_size": { rhs: "22", auto: "22" } });
});

it("refuses Windows device names for new asset folders", () => {
  expect(normalizeNewFolderPath("image", "images", "aux").ok).toBe(false);
  expect(normalizeNewFolderPath("image", "images", "auxiliary").ok).toBe(true);
});
