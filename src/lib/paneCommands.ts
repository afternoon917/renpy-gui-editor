import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import type { DockPaneId } from "./dockLayout";
import { isPaneOnScreen } from "./paneVisibility";

/**
 * Toggle a scenario pane from a shortcut, menu or palette. When the user cannot see it (other
 * workspace, background tab, behind a maximized pane) show it instead of closing it unseen.
 */
export function toggleEditorPane(pane: DockPaneId): void {
  const es = useEditorStore.getState();
  const ls = useLayoutStore.getState();
  if (es.activeWorkspace === "editor" && isPaneOnScreen(ls.dockTree, pane, ls.maximizedPane)) {
    ls.togglePane(pane);
    return;
  }
  if (es.activeWorkspace !== "editor") es.setWorkspace("editor");
  ls.ensurePaneVisible(pane);
}

/** Maximize/restore the active pane of the visible workspace (switches to the editor from graph/learn). */
export function toggleMaximizeActivePane(): void {
  const { activeWorkspace, setWorkspace } = useEditorStore.getState();
  const { activePane, activeAssetPane } = useUiOverlayStore.getState();
  const ls = useLayoutStore.getState();
  if (activeWorkspace === "gui") {
    ls.toggleMaximizeAssetPane(ls.assetMaximizedPane ?? activeAssetPane);
  } else if (activeWorkspace === "editor") {
    ls.toggleMaximizePane(ls.maximizedPane ?? activePane);
  } else {
    setWorkspace("editor");
    if (!ls.maximizedPane) ls.toggleMaximizePane(activePane);
  }
}

/** Show the code pane and open its search panel (Ctrl+H asks for the replace field). */
export function openCodeSearch(target: "code-search" | "code-replace"): void {
  useEditorStore.getState().setWorkspace("editor");
  useLayoutStore.getState().ensurePaneVisible("code");
  setTimeout(() => useUiOverlayStore.getState().requestFocus(target), 20);
}
