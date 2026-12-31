import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import type { NewProjectOptions } from "./types";

const options: NewProjectOptions = {
  parent_dir: "",
  folder_name: "hash",
  game_title: "Hash",
  build_name: "hash",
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
};

afterEach(() => vi.unstubAllGlobals());

describe("browser file hashes", () => {
  it("changes when the app rewrites a file, so a stale buffer conflicts on save", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    });
    const { root_path: root } = await api.createNewProject(options, false);
    // 저장하면 파일별 해시가 기록된다.
    const first = await api.readScriptFile(root, "gui.rpy");
    const opened = await api.saveScriptFile(root, "gui.rpy", first.content);
    const stale = { expectedHash: opened.content_hash };

    await api.applyProjectGuiDesign(root, {
      design_json: "{}",
      gui_rpy_defines: [{ key: "gui.text_size", rhs: "77" }],
      patch_gui_rpy: true,
      styles_rpy_content: null,
      write_styles_rpy: false,
      png_assets: [],
      write_png_assets: false,
    });
    await expect(api.saveScriptFile(root, "gui.rpy", opened.content, stale)).rejects.toThrow("EXTERNAL_CONFLICT");

    const applied = await api.readScriptFile(root, "gui.rpy");
    expect(applied.content).toContain("define gui.text_size = 77");
    await api.restoreProjectGuiBackup(root);
    await expect(
      api.saveScriptFile(root, "gui.rpy", applied.content, { expectedHash: applied.content_hash }),
    ).rejects.toThrow("EXTERNAL_CONFLICT");
  });

  it("restores only the files a design apply has overwritten", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    });
    const { root_path: root } = await api.createNewProject({ ...options, folder_name: "restore" }, false);
    const apply = (patch: boolean) =>
      api.applyProjectGuiDesign(root, {
        design_json: "{}",
        gui_rpy_defines: [{ key: "gui.text_size", rhs: "77" }],
        patch_gui_rpy: patch,
        styles_rpy_content: "# styles\n",
        write_styles_rpy: true,
        png_assets: [],
        write_png_assets: false,
      });
    const gui = async () => (await api.readScriptFile(root, "gui.rpy")).content;
    const edit = async (mark: string) => {
      await api.saveScriptFile(root, "gui.rpy", `${await gui()}\n# ${mark}\n`, { force: true });
    };

    await apply(false);
    await edit("first");
    await api.restoreProjectGuiBackup(root);
    expect(await gui()).toContain("# first");

    await apply(false);
    await edit("second");
    await apply(true);
    expect(await gui()).toContain("define gui.text_size = 77");
    await api.restoreProjectGuiBackup(root);
    expect(await gui()).toContain("# second");
    expect(await gui()).not.toContain("define gui.text_size = 77");
  });
});
