import { describe, expect, it } from "vitest";
import { getGuiPreset, hydrateGuiSpecFromRpy, scaleGuiSpec } from "./guiDesign";
import { defineMap, definesToApply, lastAppliedDefines, mergeExternalGuiEdits } from "./guiExternalEdits";

const spec = getGuiPreset("renpy-default");
const applied = defineMap(spec);
const gui = (over: Record<string, string> = {}) =>
  Object.entries({ ...applied, ...over })
    .map(([k, v]) => `define ${k} = ${v}`)
    .join("\n");

describe("external gui.rpy edits", () => {
  it("changes nothing when the file still holds the applied values", () => {
    const res = mergeExternalGuiEdits(spec, gui(), applied);
    expect(res).toEqual({ spec, merged: [], skipped: [] });
  });

  it("takes hand-edited values and compiles back to them", () => {
    const over = {
      "gui.text_size": "41 # 크게",
      "gui.textbox_height": "333",
      "gui.dialogue_xpos": "300",
      "gui.accent_color": '"#abcdef"  # 강조색',
    };
    const res = mergeExternalGuiEdits(spec, gui(over), applied);
    expect(res.merged.sort()).toEqual(Object.keys(over).sort());
    const back = defineMap(res.spec);
    expect(back["gui.text_size"]).toBe("41");
    expect(back["gui.textbox_height"]).toBe("333");
    expect(back["gui.dialogue_xpos"]).toBe("300");
    expect(back["gui.dialogue_width"]).toBe(applied["gui.dialogue_width"]);
    expect(spec.typography.textSize).not.toBe(41);
  });

  it("keeps values also changed in the design and preserves values without a design field", () => {
    const edited = structuredClone(spec);
    edited.typography.textSize = 55;
    const res = mergeExternalGuiEdits(
      edited,
      gui({ "gui.text_size": "41", "gui.frame_borders": "Borders(1, 2, 3, 4)" }),
      applied,
    );
    expect(res.spec.typography.textSize).toBe(55);
    expect(res.skipped).toEqual(["gui.text_size"]);
    expect(defineMap(res.spec)["gui.frame_borders"]).toBe("Borders(1, 2, 3, 4)");
  });

  it("knows the applied values only when gui.rpy was really written", () => {
    expect(lastAppliedDefines({}, spec)).toBeNull();
    expect(lastAppliedDefines({ variables: "a-1", styles: "a-2" }, spec)).toBeNull();
    expect(lastAppliedDefines({ variables: "a-1", styles: "a-1" }, spec)).toEqual(applied);
    expect(lastAppliedDefines({ variables: "a-1", defines: '{"gui.text_size":"9"}' }, spec)).toEqual({
      "gui.text_size": "9",
    });
  });
});

describe("values the app and the user both write", () => {
  const source = [
    "define gui.accent_color = '#cc6600'",
    "define gui.quick_button_text_selected_color = gui.accent_color",
    'define gui.text_size = gui.preference("size", 22)',
    "",
  ].join("\n");

  it("lets a reference follow its hand-edited target", () => {
    const hydrated = hydrateGuiSpecFromRpy(source);
    const last = defineMap(hydrated);
    const res = mergeExternalGuiEdits(hydrated, source.replace("#cc6600", "#00ff00"), last);
    expect(res.merged).toEqual(["gui.accent_color"]);
    expect(res.spec.quickMenu.selectedColor).toBe("#00ff00");
    expect(defineMap(res.spec)["gui.quick_button_text_selected_color"]).toBe("gui.accent_color");

    // 시안에서 따로 고른 색은 그대로 둔다.
    const own = structuredClone(hydrated);
    own.quickMenu.selectedColor = "#123456";
    const kept = mergeExternalGuiEdits(own, source.replace("#cc6600", "#00ff00"), last);
    expect(kept.spec.quickMenu.selectedColor).toBe("#123456");
  });

  it("writes a value again once the app has replaced the original expression", () => {
    const hydrated = hydrateGuiSpecFromRpy(`${source}define gui.name_text_size = gui.scale(30)\n`);
    hydrated.typography.textSize = 22;
    hydrated.sourceDefines!["gui.text_size"].auto = "22";
    const size = (gui: string, applied: Record<string, string>) =>
      definesToApply(hydrated, gui, applied).find((d) => d.key === "gui.text_size")?.rhs;
    const applied = { defines: '{"gui.text_size":"36"}' };
    const literal = (v: string) => source.replace('gui.preference("size", 22)', v);
    expect(size(source, {})).toBeUndefined();
    expect(size(literal("36"), applied)).toBe("22");
    // 그 뒤에 직접 고친 값은 덮어쓰지 않는다.
    expect(size(literal("40"), applied)).toBeUndefined();
    expect(size(literal("36"), { defines: "{" })).toBeUndefined();
  });

  it("ignores borders whose formula changed when an old save has no record", () => {
    const hd = scaleGuiSpec(spec, { width: 1920, height: 1080 });
    const last = lastAppliedDefines({ variables: "a-1" }, hd)!;
    expect(last).not.toHaveProperty("gui.choice_button_borders");
    expect(last).toHaveProperty("gui.frame_borders");
    const old = Object.entries({ ...defineMap(hd), "gui.choice_button_borders": "Borders(48, 20, 48, 20)" });
    const res = mergeExternalGuiEdits(hd, old.map(([k, v]) => `define ${k} = ${v}`).join("\n"), last);
    expect(res.merged).toEqual([]);
  });
});
