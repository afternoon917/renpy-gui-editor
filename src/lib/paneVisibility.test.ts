import { describe, expect, it } from "vitest";
import type { DockNode } from "./dockLayout";
import { isPaneOnScreen } from "./paneVisibility";

const tree = (activePane: "code" | "console"): DockNode => ({
  type: "split",
  id: "s",
  direction: "column",
  sizes: [50, 50],
  children: [
    { type: "leaf", id: "l", pane: "preview" },
    { type: "tabs", id: "t", panes: ["code", "console"], activePane },
  ],
});

describe("isPaneOnScreen", () => {
  it("needs the pane to be the front tab", () => {
    expect(isPaneOnScreen(tree("console"), "console", null)).toBe(true);
    expect(isPaneOnScreen(tree("code"), "console", null)).toBe(false);
    expect(isPaneOnScreen(tree("code"), "sidebar", null)).toBe(false);
  });

  it("is hidden while another pane is maximized", () => {
    expect(isPaneOnScreen(tree("console"), "console", "preview")).toBe(false);
    expect(isPaneOnScreen(tree("console"), "console", "console")).toBe(true);
  });
});
