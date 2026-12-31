import { describe, expect, it } from "vitest";
import {
  addAssetPane,
  addPane,
  ASSET_PANE_META,
  type AssetDockPaneId,
  detachTab,
  equalizeSplit,
  hasPane,
  listVisiblePanes,
  movePane,
  removePane,
  resizeSplit,
  resizeSplitWith,
  VALID_ASSET_PANE_SET,
  validateDockTree,
  validateDockTreeWith,
} from "./dockLayout";
import { ASSET_BUILTIN_PRESETS, BUILTIN_PRESETS } from "./dockPresets";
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

describe("Asset dock layout", () => {
  it("validates all 4 built-in Asset presets cleanly with no duplicate panes", () => {
    expect(ASSET_BUILTIN_PRESETS).toHaveLength(4);
    for (const preset of ASSET_BUILTIN_PRESETS) {
      const tree = preset.build();
      const validated = validateDockTreeWith<AssetDockPaneId>(
        tree,
        VALID_ASSET_PANE_SET,
        ASSET_PANE_META,
      );
      expect(validated).not.toBeNull();
      const panes = listVisiblePanes(validated!);
      expect(new Set(panes).size).toBe(panes.length);
      expect(panes.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("defaults asset-tablet to stage + inspector without list, and asset-studio to 3 panes", () => {
    const tablet = ASSET_BUILTIN_PRESETS.find((p) => p.id === "asset-tablet")!.build();
    expect(hasPane(tablet, "asset_list")).toBe(false);
    expect(hasPane(tablet, "asset_stage")).toBe(true);
    expect(hasPane(tablet, "asset_inspector")).toBe(true);

    const studio = ASSET_BUILTIN_PRESETS.find((p) => p.id === "asset-studio")!.build();
    expect(hasPane(studio, "asset_list")).toBe(true);
    expect(hasPane(studio, "asset_stage")).toBe(true);
    expect(hasPane(studio, "asset_inspector")).toBe(true);
    expect(hasPane(studio, "asset_code")).toBe(false);
  });

  it("restores asset_list left, asset_inspector right of stage, asset_code right, and activates tabbed panes", () => {
    const tablet = ASSET_BUILTIN_PRESETS.find((p) => p.id === "asset-tablet")!.build();
    const withList = addAssetPane(tablet, "asset_list");
    expect(withList.type).toBe("split");
    if (withList.type === "split") {
      expect(withList.children[0]).toMatchObject({ type: "leaf", pane: "asset_list" });
    }
    const withCode = addAssetPane(withList, "asset_code");
    expect(hasPane(withCode, "asset_code")).toBe(true);

    const noInspector = removePane(withCode, "asset_inspector", ASSET_PANE_META)!;
    expect(hasPane(noInspector, "asset_inspector")).toBe(false);
    const restoredInspector = addAssetPane(noInspector, "asset_inspector");
    expect(hasPane(restoredInspector, "asset_inspector")).toBe(true);

    const focus = ASSET_BUILTIN_PRESETS.find((p) => p.id === "asset-focus")!.build();
    const activated = addAssetPane(focus, "asset_code");
    expect(activated.type).toBe("split");
    if (activated.type === "split" && activated.children[1].type === "tabs") {
      expect(activated.children[1].activePane).toBe("asset_code");
    }
  });

  it("keeps the asset list's width when the code pane is toggled", () => {
    const before = ASSET_BUILTIN_PRESETS.find((p) => p.id === "asset-studio")!.build();
    const sizes = (n: typeof before) => (n.type === "split" ? n.sizes : []);
    let tree = before;
    for (let i = 0; i < 5; i++) {
      tree = addAssetPane(tree, "asset_code");
      expect(sizes(tree)[0]).toBeCloseTo(20, 1);
      expect(Math.min(...sizes(tree).slice(1))).toBeGreaterThanOrEqual(17.9);
      tree = removePane(tree, "asset_code", ASSET_PANE_META)!;
      expect(sizes(tree)[0]).toBeCloseTo(20, 1);
    }
    sizes(tree).forEach((v, i) => expect(Math.abs(v - sizes(before)[i])).toBeLessThanOrEqual(3));
  });

  it("merges asset_code into asset_inspector as tabs, detaches back, removes cleanly, and clamps minPct", () => {
    let tree = ASSET_BUILTIN_PRESETS.find((p) => p.id === "asset-code")!.build();
    tree = movePane(tree, "asset_code", "asset_inspector", "tab", ASSET_PANE_META);
    expect(hasPane(tree, "asset_code")).toBe(true);
    expect(hasPane(tree, "asset_inspector")).toBe(true);

    tree = detachTab(tree, "asset_code", "right", ASSET_PANE_META);
    expect(hasPane(tree, "asset_code")).toBe(true);

    const removed = removePane(tree, "asset_code", ASSET_PANE_META)!;
    expect(hasPane(removed, "asset_code")).toBe(false);

    const studio = ASSET_BUILTIN_PRESETS.find((p) => p.id === "asset-studio")!.build();
    expect(studio.type).toBe("split");
    if (studio.type !== "split") return;
    const clamped = resizeSplitWith(studio, studio.id, 0, 2, ASSET_PANE_META);
    expect(clamped.type).toBe("split");
    if (clamped.type === "split") {
      expect(clamped.sizes[0]).toBeGreaterThanOrEqual(ASSET_PANE_META.asset_list.minPct);
    }
    const clampedStage = resizeSplitWith(studio, studio.id, 1, 5, ASSET_PANE_META);
    expect(clampedStage.type).toBe("split");
    if (clampedStage.type === "split") {
      expect(clampedStage.sizes[1]).toBeGreaterThanOrEqual(ASSET_PANE_META.asset_stage.minPct);
    }
  });
});
