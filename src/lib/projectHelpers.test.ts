import { describe, expect, it } from "vitest";
import {
  buildZipBlob,
  defaultExportDestination,
  formatFileSize,
  generateBrowserStarterFiles,
  parseOptionsAndGui,
  patchOptionsAndGui,
  slugifyBuildName,
  validateBuildName,
  validateFolderName,
} from "./projectHelpers";
import { buildFlowGraphFromFiles } from "./renpyParser";

describe("project setup & export helpers", () => {
  it("slugifies and validates build.name and folder names", () => {
    expect(slugifyBuildName("Starlight Academy!")).toBe("starlight_academy");
    expect(slugifyBuildName("별빛 아카데미")).toBe("my_renpy_game");
    expect(slugifyBuildName("My---Game 2")).toBe("my_game_2");

    expect(validateBuildName("starlight_2")).toBeNull();
    expect(validateBuildName("별빛")).not.toBeNull();
    expect(validateBuildName("bad name")).not.toBeNull();
    expect(validateBuildName("bad:name")).not.toBeNull();

    expect(validateFolderName("별빛 아카데미")).toBeNull();
    expect(validateFolderName("../evil")).not.toBeNull();
    expect(validateFolderName("a/b")).not.toBeNull();
  });

  it("formats file sizes and builds default export destination paths", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(1024 * 1024 * 3.5)).toBe("3.5 MB");
    expect(defaultExportDestination("/home/user/my_game", "My Game", "1.2")).toBe(
      "/home/user/my_game-1.2-dists",
    );
    expect(defaultExportDestination("C:\\Games\\my_game", "My Game", "1.0")).toBe(
      "C:\\Games\\my_game-1.0-dists",
    );
  });

  it("parses and patches options.rpy and gui.rpy cleanly while preserving comments", () => {
    const rawOpt = [
      "## keep header",
      'define config.name = _("Old Game")',
      'define build.name = "old_game"',
      'define config.version = "1.0"',
      'define config.save_directory = "old_saves"',
      'define gui.about = _("""Line A',
      'Line B""")',
      "define config.has_sound = True",
      "define config.has_music = True",
      "define config.has_voice = False",
      "# custom comment",
      "init python:",
      "    build.classify('**~', None)",
    ].join("\n");
    const rawGui = "init python:\n    gui.init(1280, 720)\n";

    const cfg = parseOptionsAndGui(rawOpt, rawGui, "fallback", true, true, true, false);
    expect(cfg.game_title).toBe("Old Game");
    expect(cfg.build_name).toBe("old_game");
    expect(cfg.resolution_width).toBe(1280);
    expect(cfg.validation_warnings).toHaveLength(0);

    const patched = patchOptionsAndGui(rawOpt, rawGui, {
      ...cfg,
      game_title: "별빛 아카데미",
      build_name: "starlight_academy",
      version: "1.5",
      has_voice: true,
      archive_images: true,
      resolution_width: 1920,
      resolution_height: 1080,
    });
    expect(patched.optionsText).toContain("## keep header");
    expect(patched.optionsText).toContain("# custom comment");
    expect(patched.optionsText).toContain('define config.name = _("별빛 아카데미")');
    expect(patched.optionsText).toContain('define build.name = "starlight_academy"');
    expect(patched.optionsText).toContain("define config.has_voice = True");
    expect(patched.optionsText).toContain("build.classify('game/**.png', 'archive')");
    expect(patched.guiText).toContain("gui.init(1920, 1080)");
  });

  it("generates browser starter projects across all 3 templates with zero broken jumps", () => {
    for (const template of ["starter", "multichapter", "blank"] as const) {
      const files = generateBrowserStarterFiles({
        parent_dir: "/browser-projects",
        folder_name: `proj_${template}`,
        game_title: "별빛 아카데미",
        build_name: `proj_${template}`,
        version: "1.0",
        language: "korean",
        resolution_width: 1280,
        resolution_height: 720,
        theme_mode: "dark",
        accent_color: "#3b82f6",
        template,
        has_sound: true,
        has_music: true,
        has_voice: false,
        about_text: "",
        custom_font_path: null,
      });
      expect(files["options.rpy"]).toContain('build.name = "proj_');
      expect(files["gui.rpy"]).toContain("SourceHanSansLite.ttf");
      expect(files["script.rpy"]).toContain("label start:");
      const graph = buildFlowGraphFromFiles(files);
      expect(graph.warnings.filter((w) => w.kind === "broken_jump")).toHaveLength(0);
    }
  });

  it("builds a valid PKZIP blob with standard local file header signature", async () => {
    const blob = buildZipBlob([{ path: "demo/game/script.rpy", content: "label start:\n    return\n" }]);
    const buf = new Uint8Array(await blob.arrayBuffer());
    expect(buf.length).toBeGreaterThan(60);
    // PK\x03\x04 local file header
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf[2]).toBe(0x03);
    expect(buf[3]).toBe(0x04);
  });
});
