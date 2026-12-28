import { afterEach, describe, expect, it } from "vitest";
import { hasPane, listVisiblePanes, validateDockTree } from "./dockLayout";
import { getBuiltinPreset } from "./dockPresets";
import { getCssZoomFactor } from "./uiScale";

describe("tablet-16x10 preset", () => {
  it("validates cleanly and groups blocks and code into tabs for 16:10 tablets", () => {
    const preset = getBuiltinPreset("tablet-16x10");
    expect(preset).toBeDefined();
    const tree = preset!.build();
    expect(validateDockTree(tree)).not.toBeNull();

    const panes = listVisiblePanes(tree);
    for (const id of ["sidebar", "preview", "timeline", "blocks", "code", "inspector"] as const) {
      expect(hasPane(tree, id)).toBe(true);
      expect(panes).toContain(id);
    }

    expect(tree.type).toBe("split");
    if (tree.type === "split") {
      expect(tree.direction).toBe("row");
      expect(tree.sizes).toEqual([21, 53, 26]);
      const center = tree.children[1];
      expect(center.type).toBe("split");
      if (center.type === "split") {
        expect(center.direction).toBe("column");
        expect(center.sizes).toEqual([35, 14, 51]);
        const tabs = center.children[2];
        expect(tabs.type).toBe("tabs");
        if (tabs.type === "tabs") {
          expect(tabs.panes).toEqual(["blocks", "code"]);
          expect(tabs.activePane).toBe("blocks");
        }
      }
    }
  });
});

describe("getCssZoomFactor", () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalDocument === undefined) {
      // @ts-expect-error restore test env
      delete globalThis.document;
    } else {
      Object.defineProperty(globalThis, "document", { value: originalDocument, configurable: true });
    }
    if (originalWindow === undefined) {
      // @ts-expect-error restore test env
      delete globalThis.window;
    } else {
      Object.defineProperty(globalThis, "window", { value: originalWindow, configurable: true });
    }
  });

  it("reads documentElement.style.zoom even when __TAURI_INTERNALS__ exists (Android fallback)", () => {
    Object.defineProperty(globalThis, "window", {
      value: { __TAURI_INTERNALS__: {} },
      configurable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: { style: { zoom: "1.25" } } },
      configurable: true,
    });
    expect(getCssZoomFactor()).toBe(1.25);
  });

  it("returns 1 when style.zoom is empty (desktop native WebView2 zoom)", () => {
    Object.defineProperty(globalThis, "window", {
      value: { __TAURI_INTERNALS__: {} },
      configurable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: { style: { zoom: "" } } },
      configurable: true,
    });
    expect(getCssZoomFactor()).toBe(1);
  });
});
