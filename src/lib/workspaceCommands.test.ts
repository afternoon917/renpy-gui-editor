import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
});

import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { buildCommandRegistry, type CommandDeps } from "./commands";
import { readableTextOn } from "./contrast";
import { hasPane } from "./dockLayout";
import { onModalOpened } from "./modalState";
import { toggleEditorPane, toggleMaximizeActivePane } from "./paneCommands";

beforeEach(() => {
  useLayoutStore.getState().applyPreset("studio");
  useEditorStore.setState({ activeWorkspace: "editor", settingsOpen: false, projectHubOpen: false });
  useUiOverlayStore.setState({ paletteMode: null, contextMenu: null });
});

describe("pane commands", () => {
  it("toggles in place inside the editor workspace", () => {
    toggleEditorPane("preview");
    expect(hasPane(useLayoutStore.getState().dockTree, "preview")).toBe(false);
  });

  it("shows the pane instead of closing it unseen from another workspace", () => {
    for (const ws of ["graph", "learn", "gui"] as const) {
      useEditorStore.setState({ activeWorkspace: ws });
      toggleEditorPane("preview");
      expect(useEditorStore.getState().activeWorkspace).toBe("editor");
      expect(hasPane(useLayoutStore.getState().dockTree, "preview")).toBe(true);
    }
  });

  it("only maximizes a pane the user can see", () => {
    useEditorStore.setState({ activeWorkspace: "learn" });
    toggleMaximizeActivePane();
    expect(useEditorStore.getState().activeWorkspace).toBe("editor");
    expect(useLayoutStore.getState().maximizedPane).toBe(useUiOverlayStore.getState().activePane);
    toggleMaximizeActivePane();
    expect(useLayoutStore.getState().maximizedPane).toBeNull();
  });
});

describe("onModalOpened", () => {
  it("fires each time a modal opens, not on unrelated updates or closing", () => {
    const cb = vi.fn();
    const stop = onModalOpened(cb);
    useEditorStore.getState().setStatus("x");
    expect(cb).toHaveBeenCalledTimes(0);
    useEditorStore.getState().openSettings();
    useEditorStore.getState().setProjectHubOpen(true); // stacked on the first
    useEditorStore.getState().setSettingsOpen(false);
    expect(cb).toHaveBeenCalledTimes(2);
    stop();
    useUiOverlayStore.getState().openPalette("files");
    expect(cb).toHaveBeenCalledTimes(2);
  });
});

describe("command registry on mobile", () => {
  const deps = { hasProject: true, hasActiveFile: true, running: false, customPresets: [], activePane: "blocks" } as unknown as CommandDeps;
  const desktopOnly = ["run.start", "run.lint", "run.rust", "settings.engine", "pane.toggle.console", "file.open"];

  it("hides commands the device cannot run and keeps the rest", () => {
    const ids = (isMobile: boolean) => buildCommandRegistry({ ...deps, isMobile }).map((c) => c.id);
    expect(ids(false)).toEqual(expect.arrayContaining(desktopOnly));
    expect(ids(true).filter((id) => desktopOnly.includes(id))).toEqual([]);
    expect(ids(true)).toEqual(expect.arrayContaining(["export.zip", "file.save", "file.projectHub"]));
  });
});

describe("readableTextOn", () => {
  it("uses dark text on light bands and white on dark ones", () => {
    expect(readableTextOn("#e5e5e5")).toBe("#1f1f1f");
    for (const dark of ["#1f1f1f", "#3b6ea5", "#8a5a44", "#7a4959"]) expect(readableTextOn(dark)).toBe("#ffffff");
  });
});
