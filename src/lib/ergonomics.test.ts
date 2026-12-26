import { describe, expect, it } from "vitest";
import { computeRovingIndex, isImeComposing } from "./a11y";
import { parsePaletteQuery, scoreMatch } from "./commands";
import { clampNum, LAYOUT_BOUNDS, LAYOUT_DEFAULTS } from "../store/layoutStore";

describe("desktop editor ergonomics helpers", () => {
  it("computes vertical, horizontal, and row-major grid roving indices cleanly", () => {
    expect(computeRovingIndex(0, 5, "ArrowDown", { orientation: "vertical", wrap: true })).toBe(1);
    expect(computeRovingIndex(0, 5, "ArrowUp", { orientation: "vertical", wrap: true })).toBe(4);
    expect(computeRovingIndex(0, 5, "ArrowUp", { orientation: "vertical", wrap: false })).toBe(0);
    expect(computeRovingIndex(4, 5, "ArrowRight", { orientation: "horizontal", wrap: true })).toBe(0);
    expect(computeRovingIndex(0, 5, "ArrowLeft", { orientation: "horizontal", wrap: true })).toBe(4);
    expect(computeRovingIndex(2, 5, "Home")).toBe(0);
    expect(computeRovingIndex(2, 5, "End")).toBe(4);
    expect(computeRovingIndex(2, 20, "PageDown", { pageSize: 10 })).toBe(12);
    expect(computeRovingIndex(3, 20, "PageUp", { pageSize: 10 })).toBe(0);

    // 7-item 2-column grid (rows: [0,1], [2,3], [4,5], [6])
    expect(computeRovingIndex(0, 7, "ArrowDown", { orientation: "grid", cols: 2, wrap: true })).toBe(2);
    expect(computeRovingIndex(5, 7, "ArrowDown", { orientation: "grid", cols: 2, wrap: true })).toBe(1);
    expect(computeRovingIndex(1, 7, "ArrowUp", { orientation: "grid", cols: 2, wrap: true })).toBe(5);
    expect(computeRovingIndex(0, 7, "ArrowUp", { orientation: "grid", cols: 2, wrap: true })).toBe(6);
    expect(computeRovingIndex(0, 0, "ArrowDown")).toBeNull();
  });

  it("parses Command Palette prefixes and ranks fuzzy matches accurately", () => {
    expect(parsePaletteQuery(">테마", "files")).toEqual({ mode: "commands", term: "테마" });
    expect(parsePaletteQuery(":42", "commands")).toEqual({ mode: "line", term: "42" });
    expect(parsePaletteQuery("script.rpy", "files")).toEqual({ mode: "files", term: "script.rpy" });
    expect(parsePaletteQuery("다크", "commands")).toEqual({ mode: "commands", term: "다크" });

    const exact = scoreMatch("start", "start");
    const prefix = scoreMatch("start", "start_game");
    const sub = scoreMatch("start", "jump_start");
    const seq = scoreMatch("st", "script.rpy");
    const miss = scoreMatch("zzz", "script.rpy");

    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(sub);
    expect(sub).toBeGreaterThan(seq);
    expect(seq).toBeGreaterThan(0);
    expect(miss).toBe(-1);
  });

  it("clamps pane layout dimensions within configured bounds", () => {
    expect(clampNum(100, LAYOUT_BOUNDS.sidebarWidth.min, LAYOUT_BOUNDS.sidebarWidth.max)).toBe(180);
    expect(clampNum(999, LAYOUT_BOUNDS.sidebarWidth.min, LAYOUT_BOUNDS.sidebarWidth.max)).toBe(420);
    expect(clampNum(Number.NaN, LAYOUT_BOUNDS.blocksRatio.min, LAYOUT_BOUNDS.blocksRatio.max)).toBe(22);
    expect(LAYOUT_DEFAULTS.stageHeight).toBeLessThanOrEqual(LAYOUT_BOUNDS.stageHeight.max);
    expect(LAYOUT_DEFAULTS.stageHeight).toBeGreaterThanOrEqual(LAYOUT_BOUNDS.stageHeight.min);
  });

  it("detects Korean IME composition reliably", () => {
    expect(isImeComposing({ isComposing: true })).toBe(true);
    expect(isImeComposing({ keyCode: 229 })).toBe(true);
    expect(isImeComposing({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeComposing({ isComposing: false, keyCode: 13 })).toBe(false);
  });
});
