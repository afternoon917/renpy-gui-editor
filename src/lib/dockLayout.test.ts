import { describe, expect, it } from "vitest";
import {
  addPane,
  detachTab,
  equalizeSplit,
  hasPane,
  listVisiblePanes,
  movePane,
  removePane,
  resizeSplit,
  validateDockTree,
} from "./dockLayout";
import { BUILTIN_PRESETS } from "./dockPresets";
import { clampUiScale, formatScalePct, UI_SCALE_MAX, UI_SCALE_MIN } from "./uiScale";

describe("modular dock layout engine", () => {
  it("validates all 5 built-in presets cleanly with no duplicate panes", () => {
    expect(BUILTIN_PRESETS).toHaveLength(5);
    for (const preset of BUILTIN_PRESETS) {
      const tree = preset.build();
      const validated = validateDockTree(tree);
      expect(validated).not.toBeNull();
      const panes = listVisiblePanes(validated!);
      expect(new Set(panes).size).toBe(panes.length);
      expect(panes.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("supports left/right/top/bottom split, tab stacking, swap, and detach operations", () => {
    let tree = BUILTIN_PRESETS[0].build();
    expect(hasPane(tree, "sidebar")).toBe(true);
    expect(hasPane(tree, "inspector")).toBe(true);

    // Move inspector to tab with blocks
    tree = movePane(tree, "inspector", "blocks", "tab");
    expect(listVisiblePanes(tree)).toContain("inspector");
    expect(listVisiblePanes(tree)).toContain("blocks");

    // Detach inspector back into a right sibling split
    tree = detachTab(tree, "inspector", "right");
    expect(hasPane(tree, "inspector")).toBe(true);

    // Move sidebar to bottom of code
    tree = movePane(tree, "sidebar", "code", "bottom");
    expect(hasPane(tree, "sidebar")).toBe(true);

    // Swap preview and timeline
    const beforeSwap = listVisiblePanes(tree);
    tree = movePane(tree, "preview", "timeline", "swap");
    const afterSwap = listVisiblePanes(tree);
    expect(afterSwap.sort()).toEqual(beforeSwap.sort());
    expect(tree).not.toBeNull();

    // Left / top splits preserve uniqueness
    tree = movePane(tree, "timeline", "blocks", "left");
    tree = movePane(tree, "code", "preview", "top");
    const finalPanes = listVisiblePanes(tree);
    expect(new Set(finalPanes).size).toBe(finalPanes.length);
  });

  it("auto-prunes removed panes and restores closed panes via addPane", () => {
    const base = BUILTIN_PRESETS[0].build();
    const withoutCode = removePane(base, "code");
    expect(withoutCode).not.toBeNull();
    expect(hasPane(withoutCode!, "code")).toBe(false);

    const restored = addPane(withoutCode!, "code");
    expect(hasPane(restored, "code")).toBe(true);

    const withConsole = addPane(restored, "console");
    expect(hasPane(withConsole, "console")).toBe(true);
    const panes = listVisiblePanes(withConsole);
    expect(new Set(panes).size).toBe(panes.length);
  });

  it("clamps split resizing while preserving adjacent sum and equalizes splits", () => {
    const base = BUILTIN_PRESETS[0].build();
    expect(base.type).toBe("split");
    if (base.type !== "split") return;

    const pairSum = base.sizes[0] + base.sizes[1];
    const resized = resizeSplit(base, base.id, 0, 2); // below minPct 12%
    expect(resized.type).toBe("split");
    if (resized.type === "split") {
      expect(resized.sizes[0]).toBeGreaterThanOrEqual(12);
      expect(Math.round((resized.sizes[0] + resized.sizes[1]) * 100) / 100).toBe(pairSum);
    }

    const eq = equalizeSplit(resized, base.id);
    expect(eq.type).toBe("split");
    if (eq.type === "split") {
      const total = Math.round(eq.sizes.reduce((a, b) => a + b, 0));
      expect(total).toBe(100);
      expect(Math.abs(eq.sizes[0] - eq.sizes[1])).toBeLessThanOrEqual(0.5);
    }
  });

  it("recovers gracefully from malformed persisted dock trees", () => {
    expect(validateDockTree(null)).toBeNull();
    expect(validateDockTree({ type: "leaf", id: "bad", pane: "unknown" })).toBeNull();
    const deduped = validateDockTree({
      type: "split",
      id: "s",
      direction: "row",
      sizes: [50, 50],
      children: [
        { type: "leaf", id: "a", pane: "code" },
        { type: "leaf", id: "b", pane: "code" },
      ],
    });
    expect(deduped).toEqual({ type: "leaf", id: "a", pane: "code" });
  });
});

describe("UI scale clamping", () => {
  it("clamps UI scale within 75% to 150% and formats percentage labels", () => {
    expect(clampUiScale(0.2)).toBe(UI_SCALE_MIN);
    expect(clampUiScale(2.5)).toBe(UI_SCALE_MAX);
    expect(clampUiScale(Number.NaN)).toBe(1.0);
    expect(clampUiScale(1.149)).toBe(1.15);
    expect(formatScalePct(1.25)).toBe("125%");
    expect(formatScalePct(0.8)).toBe("80%");
  });
});
