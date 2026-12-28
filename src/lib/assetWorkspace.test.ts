import { describe, it, expect } from "vitest";
import { compileGuiDefines, compileGuiStylesRpy, getGuiPreset, serializeGuiCss } from "./guiDesign";
import { position, boxTop } from "./guiPosition";
import { parseDraft, groupOf, type Draft } from "./drafts";
import { imageDefaults } from "./imageEdit";
import { audioDefaults } from "./assetEdit";

describe("project asset workspace", () => {
  const s = getGuiPreset("letter");
  it("preserves dialogue width when moving it and confines the menu", () => {
    const t = position(s, "dialogue-move", 31, 0).next.textbox;
    expect(t.paddingLeft + t.paddingRight).toBe(s.textbox.paddingLeft + s.textbox.paddingRight);
    expect(position(s, "nav-x", -5000, 12).next.overlays.navigationXpos).toBe(0);
  });
  it("emits the same textbox alignment as the preview", () => {
    const orig = boxTop(s);
    const moved = position(s, "textbox", 0, -57).next;
    expect(boxTop(moved)).toBe(orig - 57);
    expect(boxTop(s)).toBe(orig);
    const align = Number(compileGuiDefines(moved).find((d) => d.key === "gui.textbox_yalign")!.rhs);
    expect(Math.round(align * (s.resolution.height - s.textbox.height - s.textbox.marginBottom))).toBe(
      orig - 57,
    );
    expect(boxTop(position(s, "textbox", 0, -5000).next)).toBe(0);
  });
  it("exports dragged choice and notification positions without editing screens.rpy", () => {
    const next = position(position(s, "choice", 30, 25).next, "notify", 11, 13).next;
    const styles = compileGuiStylesRpy(next);
    expect(styles).toContain("style choice_vbox:");
    expect(styles).toContain("xpos " + (s.resolution.width / 2 + 30));
    expect(styles).toContain("style notify_frame:\n    xpos 29");
    expect(compileGuiDefines(next)).toContainEqual({ key: "gui.notify_ypos", rhs: "58" });
  });
  it("persists CSS source, image stacks and audio loops as editor documents", () => {
    const doc: Draft = {
      version: 1,
      id: "demo-1",
      updated: 10,
      name: "시안 A",
      data: { kind: "gui", spec: s, css: "/* 원문 */" + serializeGuiCss(s) },
    };
    for (const d of [
      doc,
      { ...doc, data: { kind: "image", path: "images/bg.png", settings: imageDefaults(1280, 720) } },
      { ...doc, data: { kind: "audio", path: "audio/theme.ogg", settings: audioDefaults(12, "BGM") } },
    ]) {
      const copy = parseDraft(JSON.stringify(d));
      expect(copy).toEqual(d);
      expect(groupOf(copy)).toBe(d === doc ? "designs" : "asset-edits");
    }
    expect(() => parseDraft(JSON.stringify({ ...doc, id: "../a" }))).toThrow();
    expect(() => parseDraft(JSON.stringify({ ...doc, version: 2 }))).toThrow();
  });
});
