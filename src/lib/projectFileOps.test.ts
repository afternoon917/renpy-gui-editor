import { describe, expect, it } from "vitest";
import {
  buildScriptTemplate,
  buildTranslationTemplate,
  extractOldStrings,
  generateBrowserStarterFiles,
  parseOptionsAndGui,
  patchOptionsAndGui,
  patchRpyDefines,
  sanitizeScriptRelPath,
  validateFolderName,
} from "./projectHelpers";

const OPTIONS = [
  "## header",
  'define config.name = _("Old")  # title',
  'define build.name = "old"',
  'define config.version = "1.0"',
  'define build.version = "1.0"',
  'define config.save_directory = "old-1"',
  'define gui.about = _p("""',
  '""")',
  "define config.has_sound = True",
  "define config.has_music = True",
  "define config.has_voice = False",
  "",
].join("\r\n");
const GUI = "init python:\n    gui.init(1280, 720)\n";

describe("options.rpy patching", () => {
  it("leaves both files untouched when nothing changed", () => {
    const cfg = parseOptionsAndGui(OPTIONS, GUI, "x", true);
    expect(cfg.about_text).toBe("");
    expect(patchOptionsAndGui(OPTIONS, GUI, cfg)).toEqual({ optionsText: OPTIONS, guiText: GUI });
  });

  it("keeps the _p wrapper, trailing comments and CRLF of changed fields", () => {
    const cfg = parseOptionsAndGui(OPTIONS, GUI, "x", true);
    const next = patchOptionsAndGui(OPTIONS, GUI, { ...cfg, game_title: "New", about_text: "First\n\nSecond" });
    expect(next.optionsText).toBe(
      OPTIONS.replace('_("Old")', '_("New")').replace(
        '_p("""\r\n""")',
        '_p("""\r\nFirst\r\n\r\nSecond\r\n""")',
      ),
    );
    expect(parseOptionsAndGui(next.optionsText, GUI, "x", true).about_text).toBe("First\n\nSecond");
  });
});

describe("patchRpyDefines", () => {
  it("replaces whole multi-line values and the last duplicate, keeping comments", () => {
    const text = [
      "define gui.frame_borders = Borders(",
      "    4, 4, # left )",
      "    4, 4)  # keep",
      "define gui.text_size = 20",
      "define gui.text_size = 22 # effective",
      'define gui.note = """',
      "define gui.text_size = 1",
      '"""',
      "",
    ].join("\n");
    expect(
      patchRpyDefines(text, [
        { key: "gui.frame_borders", rhs: "Borders(1, 2, 3, 4)" },
        { key: "gui.text_size", rhs: "30" },
        { key: "gui.new", rhs: "None" },
      ]),
    ).toBe(
      [
        "define gui.frame_borders = Borders(1, 2, 3, 4)  # keep",
        "define gui.text_size = 20",
        "define gui.text_size = 30 # effective",
        'define gui.note = """',
        "define gui.text_size = 1",
        '"""',
        "",
        "define gui.new = None",
      ].join("\n"),
    );
  });

  it("only touches the first line of an unterminated value", () => {
    expect(patchRpyDefines("define gui.a = (1,\ndefine gui.b = 2\n", [{ key: "gui.b", rhs: "3" }])).toBe(
      "define gui.a = (1,\ndefine gui.b = 3\n",
    );
  });
});

describe("script and translation templates", () => {
  it("keeps Korean letters in labels and avoids existing ones", () => {
    expect(buildScriptTemplate("챕터.rpy", "label")).toContain("label 챕터:");
    expect(buildScriptTemplate("1장.rpy", "label")).toContain("label scene_1장:");
    expect(buildScriptTemplate("!!.rpy", "label")).toContain("label scene_new:");
    expect(buildScriptTemplate("start.rpy", "label", ["start", "start_2"])).toContain("label start_3:");
  });

  it("escapes source strings once and skips ones that are already translated", () => {
    const source = String.raw`$ a = _("He said \"hi\"")
$ b = _("line1\nline2")
$ c = _('It\'s \uac00')
$ d = _("Done")`;
    const existing = extractOldStrings('translate korean strings:\n    old "Done"\n    new "완료"\n');
    expect(existing).toEqual(["Done"]);
    const out = buildTranslationTemplate("korean", "a.rpy", source, "strings", existing);
    expect(out).toContain(String.raw`old "He said \"hi\""`);
    expect(out).toContain(String.raw`old "line1\nline2"`);
    expect(out).toContain(`old "It's 가"`);
    expect(out).not.toContain("Done");
    expect(extractOldStrings(out)).toEqual(['He said "hi"', "line1\nline2", "It's 가"]);
  });

  it("emits only comments when there is nothing to translate", () => {
    for (const mode of ["strings", "empty", "dialogue"] as const) {
      const out = buildTranslationTemplate("korean", "a.rpy", 'label start:\n    "Hi"\n', mode);
      expect(out.split("\n").every((l) => l === "" || l.startsWith("#"))).toBe(true);
    }
  });
});

describe("names and starter text", () => {
  it("rejects Windows reserved names", () => {
    expect(sanitizeScriptRelPath("nul.rpy").ok).toBe(false);
    expect(sanitizeScriptRelPath("con/a.rpy").ok).toBe(false);
    expect(sanitizeScriptRelPath("console.rpy").ok).toBe(true);
    expect(validateFolderName("COM1")).not.toBeNull();
    expect(validateFolderName("COM10")).toBeNull();
  });

  it("escapes brackets of the title in starter dialogue only", () => {
    for (const language of ["korean", "english", "japanese"] as const) {
      const files = generateBrowserStarterFiles({
        parent_dir: "/p",
        folder_name: "demo",
        game_title: "[데모] {별빛}",
        build_name: "demo",
        version: "1.0",
        language,
        resolution_width: 1280,
        resolution_height: 720,
        theme_mode: "dark",
        accent_color: "#3b82f6",
        template: "starter",
        has_sound: true,
        has_music: true,
        has_voice: false,
        about_text: "",
        custom_font_path: null,
      });
      expect(files["script.rpy"]).toContain("[[데모] {{별빛}");
      expect(files["options.rpy"]).toContain('_("[데모] {별빛}")');
    }
  });
});
