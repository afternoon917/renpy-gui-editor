import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { setConfirmTestHandler } from "./confirmDialog";
import type { Draft } from "./drafts";
import { getGuiPreset } from "./guiDesign";
import type { NewProjectOptions } from "./types";
import { useEditorStore } from "../store/editorStore";
import { nameDraft, updateDraft, useBench } from "../store/workbench";

const drafts = new Map<string, string>();

vi.mock("./drafts", async () => ({
  ...(await vi.importActual<typeof import("./drafts")>("./drafts")),
  listDrafts: async (root: string, group: string) =>
    [...drafts].filter(([k]) => k.startsWith(`${root}|${group}|`)).map(([, v]) => v),
  writeDraft: async (root: string, group: string, id: string, doc: Draft | null) => {
    if (doc) drafts.set(`${root}|${group}|${id}`, JSON.stringify(doc));
    else drafts.delete(`${root}|${group}|${id}`);
  },
}));

const options = (folder_name: string): NewProjectOptions => ({
  parent_dir: "",
  folder_name,
  game_title: folder_name,
  build_name: folder_name,
  version: "1.0",
  language: "korean",
  resolution_width: 1280,
  resolution_height: 720,
  theme_mode: "dark",
  accent_color: "#0099cc",
  template: "blank",
  has_sound: true,
  has_music: true,
  has_voice: false,
  about_text: "",
  custom_font_path: null,
});

const SAMPLE = "label start:\n    return\n";
const store = () => useEditorStore.getState();
let gate: Promise<void> | null = null;

beforeEach(() => {
  drafts.clear();
  gate = null;
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.stubGlobal("fetch", async (url: string) => {
    await gate;
    return new Response(
      url.endsWith("manifest.json") ? JSON.stringify({ name: "sample", scripts: ["script.rpy"], images: [], audio: [] }) : SAMPLE,
    );
  });
  setConfirmTestHandler(() => "discard");
});

afterEach(() => {
  setConfirmTestHandler(null);
  useEditorStore.setState({ dirty: false });
  useBench.setState({ dirty: false });
  vi.unstubAllGlobals();
});

describe("browser project files", () => {
  it("survive cancelling another project after it has loaded", async () => {
    await store().createNewProject(options("mine"), false);
    const root = store().projectIndex!.root_path;
    const optionsRpy = (await api.readScriptFile(root, "options.rpy")).content;
    await store().openFile("script.rpy");

    for (const open of [() => store().openSample(), () => store().createNewProject(options("mine"), false)]) {
      let release = () => {};
      gate = new Promise((r) => (release = r));
      const opening = open();
      const typed = `${store().content}# 입력\n`;
      await Promise.resolve();
      setConfirmTestHandler(() => "cancel");
      store().setContentFromEditor(typed);
      release();
      expect(await opening).toBe(false);
      expect(store().projectIndex!.root_path).toBe(root);
      expect((await api.readScriptFile(root, "options.rpy")).content).toBe(optionsRpy);
      expect(await store().saveActiveFile()).toBe(true);
      expect(store().projectIndex!.root_path).toBe(root);
      expect((await api.readScriptFile(root, "script.rpy")).content).toBe(typed);
    }
  });

  it("keeps saved work when the sample is opened again and rejects unknown roots", async () => {
    const { root_path: root } = await api.openSampleProject();
    await api.saveScriptFile(root, "script.rpy", "# SAVED\n");
    await api.openSampleProject();
    expect((await api.readScriptFile(root, "script.rpy")).content).toBe("# SAVED\n");
    await expect(api.openProject("/browser-projects/none")).rejects.toThrow("/browser-projects/none");
  });
});

describe("applying a design to gui.rpy", () => {
  const all = { patchGuiRpy: true, writePngAssets: false, writeStylesRpy: false };
  const root = () => store().projectIndex!.root_path;
  const gui = async () => (await api.readScriptFile(root(), "gui.rpy")).content;
  const edit = async (from: RegExp, to: string) => {
    const before = await gui();
    expect(before).toMatch(from);
    await api.saveScriptFile(root(), "gui.rpy", before.replace(from, to), { force: true });
  };
  const setSize = (textSize: number) => {
    const spec = structuredClone(store().activeGuiDesign!);
    spec.typography.textSize = textSize;
    store().setActiveGuiDesign(spec);
  };

  beforeEach(async () => {
    await store().createNewProject(options("design"), false);
    await edit(/$/, 'define gui.text_size = gui.preference("size", 22)\n');
    await store().loadProjectGuiDesign();
  });

  it("writes a value set back to the one the file started with", async () => {
    const start = store().activeGuiDesign!.typography.textSize;
    setSize(36);
    expect(await store().applyActiveGuiDesign(all)).toBe(true);
    expect(await gui()).toContain("define gui.text_size = 36");
    setSize(start);
    expect(await store().applyActiveGuiDesign(all)).toBe(true);
    expect(await gui()).toContain(`define gui.text_size = ${start}\n`);
  });

  it("merges hand edits into the draft that opens, even if another one was applied", async () => {
    setSize(26);
    await store().applyActiveGuiDesign(all);
    useBench.setState({ rename: "duplicate" });
    await nameDraft("B안");
    expect(useBench.getState().current?.name).toBe("B안");
    await edit(/define gui\.text_size = 26/, "define gui.text_size = 40");
    await store().loadProjectGuiDesign();
    expect(useBench.getState().current?.name).toBe("B안");
    expect(store().statusMessage).toContain("반영했습니다: gui.text_size");
    expect(store().activeGuiDesign!.typography.textSize).toBe(40);
    await store().applyActiveGuiDesign(all);
    expect(await gui()).toContain("define gui.text_size = 40");

    // 열리는 시안이 스스로 바꾼 값은 덮어쓴다고 알린다.
    setSize(50);
    updateDraft({ kind: "gui", spec: store().activeGuiDesign!, css: store().activeGuiCss });
    useBench.setState({ rename: "duplicate" });
    await nameDraft("C안");
    await edit(/define gui\.text_size = 40/, "define gui.text_size = 41");
    await store().loadProjectGuiDesign();
    expect(store().activeGuiDesign!.typography.textSize).toBe(50);
    expect(store().statusMessage).toContain("덮어씁니다: gui.text_size");
  });

  it("checks a saved design before using it", async () => {
    const saved = getGuiPreset("renpy-default");
    saved.textbox.borderColor = "url(http://example.com/c.png)";
    saved.textbox.height = 201;
    localStorage.setItem(`renpy-studio-gui-design:${root()}`, JSON.stringify(saved));
    await store().loadProjectGuiDesign();
    expect(JSON.stringify(store().activeGuiDesign)).not.toContain("example.com");
    expect(store().activeGuiDesign!.textbox.height).toBe(201);
  });
});
