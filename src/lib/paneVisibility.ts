import type { DockNode, DockPaneId } from "./dockLayout";

/** True when the pane is really on screen: not behind another tab or a maximized pane */
export function isPaneOnScreen(
  root: DockNode<DockPaneId>,
  pane: DockPaneId,
  maximized: DockPaneId | null,
): boolean {
  if (maximized && maximized !== pane) return false;
  if (root.type === "leaf") return root.pane === pane;
  if (root.type === "tabs") return root.activePane === pane;
  return root.children.some((child) => isPaneOnScreen(child, pane, maximized));
}
