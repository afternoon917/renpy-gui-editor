import { describe, expect, it } from "vitest";
import { analyzeCharacterProfile, listCandidateImageTags } from "./characterProfile";
import {
  buildScriptTemplate,
  buildTranslationRelPath,
  buildTranslationTemplate,
  sanitizeScriptRelPath,
} from "./projectHelpers";
import type { CharacterDef, ImageAsset } from "./types";

describe("v0.6 project file and translation helpers", () => {
  it("sanitizes script relative paths and rejects traversal/invalid characters", () => {
    expect(sanitizeScriptRelPath("chapter2")).toEqual({ ok: true, relPath: "chapter2.rpy" });
    expect(sanitizeScriptRelPath("scenes\\act1.rpy")).toEqual({ ok: true, relPath: "scenes/act1.rpy" });
    expect(sanitizeScriptRelPath("").ok).toBe(false);
    expect(sanitizeScriptRelPath("../hack.rpy").ok).toBe(false);
    expect(sanitizeScriptRelPath("a/../../hack.rpy").ok).toBe(false);
    expect(sanitizeScriptRelPath("bad:name.rpy").ok).toBe(false);
    expect(sanitizeScriptRelPath("bad*name?.rpy").ok).toBe(false);
  });

  it("builds translation paths and extracts translatable strings", () => {
    expect(buildTranslationRelPath("korean", "script.rpy")).toEqual({
      ok: true,
      relPath: "tl/korean/script.rpy",
    });
    expect(buildTranslationRelPath("en-us", "chapter2")).toEqual({
      ok: true,
      relPath: "tl/en-us/chapter2.rpy",
    });
    expect(buildTranslationRelPath("한글!", "script.rpy").ok).toBe(false);

    const script = 'define config.name = _("The Question")\nlabel start:\n    "Hi"\n';
    const tpl = buildTranslationTemplate("korean", "options.rpy", script, "strings");
    expect(tpl).toContain("translate korean strings:");
    expect(tpl).toContain('old "The Question"');
    expect(tpl).toContain('new "The Question"');

    const dlgTpl = buildTranslationTemplate("korean", "script.rpy", script, "dialogue");
    // Dialogue ids contain a hash only Ren'Py can compute, so nothing but guidance is emitted.
    expect(dlgTpl.split("\n").every((l) => l === "" || l.startsWith("#"))).toBe(true);
    expect(dlgTpl).toContain("Generate Translations");

    const scTpl = buildScriptTemplate("chapter2.rpy", "label");
    expect(scTpl).toContain("label chapter2:");
  });
});

describe("v0.6 character profile analyzer", () => {
  const images: ImageAsset[] = [
    {
      rel_path: "images/bg uni.jpg",
      abs_path: "/sample-project/game/images/bg uni.jpg",
      spec: "bg uni",
      tag: "bg",
      attrs: ["uni"],
      explicit_def: false,
      is_gui: false,
    },
    {
      rel_path: "images/sylvie green normal.png",
      abs_path: "/sample-project/game/images/sylvie green normal.png",
      spec: "sylvie green normal",
      tag: "sylvie",
      attrs: ["green", "normal"],
      explicit_def: false,
      is_gui: false,
    },
    {
      rel_path: "images/sylvie green smile.png",
      abs_path: "/sample-project/game/images/sylvie green smile.png",
      spec: "sylvie green smile",
      tag: "sylvie",
      attrs: ["green", "smile"],
      explicit_def: false,
      is_gui: false,
    },
    {
      rel_path: "images/sylvie blue giggle.png",
      abs_path: "/sample-project/game/images/sylvie blue giggle.png",
      spec: "sylvie blue giggle",
      tag: "sylvie",
      attrs: ["blue", "giggle"],
      explicit_def: false,
      is_gui: false,
    },
    {
      rel_path: "gui/button.png",
      abs_path: "/sample-project/game/gui/button.png",
      spec: "button",
      tag: "button",
      attrs: [],
      explicit_def: false,
      is_gui: true,
    },
  ];

  const scripts: Record<string, string> = {
    "script.rpy": [
      'define s = Character("Sylvie", color="#c8ffc8")',
      "label start:",
      "    show sylvie green normal at center",
      '    s "Hello!"',
      '    s green smile "Nice to meet you!"',
    ].join("\n"),
    "tl/korean/script.rpy": 's "안녕!"\n',
  };

  it("excludes bg and gui tags from candidate image tags", () => {
    expect(listCandidateImageTags(images)).toEqual(["sylvie"]);
  });

  it("analyzes sprites and dialogue counts using display_name fallback or explicit image_tag", () => {
    const sylvie: CharacterDef = {
      var_name: "s",
      display_name: "Sylvie",
      color: "#c8ffc8",
      image_tag: null,
      file: "script.rpy",
      line: 1,
    };
    const prof = analyzeCharacterProfile(sylvie, scripts, images);
    expect(prof.effectiveTag).toBe("sylvie");
    expect(prof.tagSource).toBe("name_match");
    expect(prof.dialogueCount).toBe(2); // ignores tl/
    expect(prof.usedSprites.length).toBe(2);
    expect(prof.availableSprites.length).toBe(3);
    expect(prof.availableSprites.find((a) => a.spec === "sylvie blue giggle")?.usageCount).toBe(0);

    const explicit: CharacterDef = { ...sylvie, display_name: "Heroine", image_tag: "sylvie" };
    const prof2 = analyzeCharacterProfile(explicit, scripts, images);
    expect(prof2.tagSource).toBe("explicit");
    expect(prof2.effectiveTag).toBe("sylvie");
  });
});
