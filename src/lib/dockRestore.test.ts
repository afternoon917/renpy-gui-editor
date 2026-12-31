import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activatePaneInTabs,
  addAssetPane,
  addPane,
  ASSET_PANE_META,
  type DockNode,
  listVisiblePanes,
  removePane,
  setActiveTabInGroup,
} from "./dockLayout";
import { ASSET_BUILTIN_PRESETS, BUILTIN_PRESETS } from "./dockPresets";

interface Rect { x: number; y: number; w: number; h: number }

/** Pane rectangles in % of the whole dock, so nesting does not matter. */
function rects<P extends string>(node: DockNode<P>, box: Rect = { x: 0, y: 0, w: 100, h: 100 }): Record<string, Rect> {
  if (node.type === "leaf") return { [node.pane]: box };
  if (node.type === "tabs") return Object.fromEntries(node.panes.map((p) => [p, box]));
  const out: Record<string, Rect> = {};
  let off = 0;
  node.children.forEach((child, i) => {
    const s = node.sizes[i] / 100;
    Object.assign(
      out,
      rects(
        child,
        node.direction === "row"
          ? { x: box.x + off * box.w, y: box.y, w: s * box.w, h: box.h }
          : { x: box.x, y: box.y + off * box.h, w: box.w, h: s * box.h },
      ),
    );
    off += s;
  });
  return out;
}

function worstDrift(a: Record<string, Rect>, b: Record<string, Rect>): number {
  expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
  return Math.max(
    ...Object.keys(a).flatMap((p) => (["x", "y", "w", "h"] as const).map((k) => Math.abs(a[p][k] - b[p][k]))),
  );
}

describe("closing and reopening a pane", () => {
  for (const preset of BUILTIN_PRESETS) {
    for (const pane of listVisiblePanes(preset.build())) {
      // Tab membership is not recorded once a group collapses, so it reopens as a split.
      if (preset.id === "compact" && (pane === "blocks" || pane === "code")) continue;
      it(`${preset.id}: ${pane} returns close to its original place`, () => {
        const before = preset.build();
        const after = addPane(removePane(before, pane)!, pane);
        expect(worstDrift(rects(before), rects(after))).toBeLessThanOrEqual(8);
      });
    }
  }

  it("does not drift when the preview is toggled repeatedly", () => {
    const before = BUILTIN_PRESETS[0].build();
    let tree = before;
    for (let i = 0; i < 5; i++) tree = addPane(removePane(tree, "preview")!, "preview");
    expect(worstDrift(rects(before), rects(tree))).toBeLessThanOrEqual(1);
  });

  it("never leaves a sliver after closing two panes and reopening them in either order", () => {
    for (const preset of BUILTIN_PRESETS) {
      const panes = listVisiblePanes(preset.build());
      for (const a of panes) {
        for (const b of panes) {
          if (a === b) continue;
          const closed = removePane(removePane(preset.build(), a)!, b)!;
          const tree = addPane(addPane(closed, a), b);
          const r = rects(tree);
          expect(listVisiblePanes(tree).sort()).toEqual([...panes].sort());
          expect(r.preview.h, `${preset.id} -${a} -${b}`).toBeGreaterThanOrEqual(15);
          expect(r.timeline.h, `${preset.id} -${a} -${b}`).toBeGreaterThanOrEqual(7);
        }
      }
    }
  });

  for (const preset of ASSET_BUILTIN_PRESETS.filter((p) => p.id !== "asset-focus")) {
    for (const pane of listVisiblePanes(preset.build())) {
      it(`${preset.id}: ${pane} returns close to its original place`, () => {
        const before = preset.build();
        const after = addAssetPane(removePane(before, pane, ASSET_PANE_META)!, pane);
        expect(worstDrift(rects(before), rects(after))).toBeLessThanOrEqual(12);
      });
    }
  }
});

describe("activating an already active pane", () => {
  it("keeps the tree reference when nothing changes", () => {
    for (const preset of BUILTIN_PRESETS) {
      const tree = preset.build();
      for (const pane of listVisiblePanes(tree)) {
        if (preset.id === "compact" && pane === "code") continue;
        expect(activatePaneInTabs(tree, pane)).toBe(tree);
      }
      expect(setActiveTabInGroup(tree, "tablet-tabs", "blocks")).toBe(tree);
    }
  });
});

describe("ensurePaneVisible", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("keeps the selected preset unless a pane is added", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    const { useLayoutStore } = await import("../store/layoutStore");
    const ls = useLayoutStore.getState();
    ls.applyPreset("compact");
    ls.ensurePaneVisible("inspector");
    expect(useLayoutStore.getState().activePresetId).toBe("compact");
    ls.ensurePaneVisible("code"); // only switches the tab
    expect(useLayoutStore.getState().activePresetId).toBe("compact");
    ls.ensurePaneVisible("console");
    expect(useLayoutStore.getState().activePresetId).toBeNull();
  });
});
