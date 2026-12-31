import { create } from "zustand";
import type { SilkIconName } from "../components/SilkIcon";
import type { AssetDockPaneId, DockPaneId } from "../lib/dockLayout";

export type PaletteMode = null | "commands" | "files" | "line";
export type FocusTarget =
  | "sidebar"
  | "preview"
  | "timeline"
  | "blocks"
  | "code"
  | "code-search"
  | "code-replace"
  | "inspector"
  | "console";

export type ContextMenuItem =
  | { type: "separator" }
  | {
      type?: "item";
      id: string;
      label: string;
      shortcut?: string;
      icon?: SilkIconName;
      checked?: boolean;
      disabled?: boolean;
      danger?: boolean;
      onSelect: () => void;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  triggerEl: HTMLElement | null;
}

interface UiOverlayState {
  paletteMode: PaletteMode;
  contextMenu: ContextMenuState | null;
  focusRequest: { target: FocusTarget; token: number } | null;
  activePane: DockPaneId;
  draggingDockPane: DockPaneId | null;
  activeAssetPane: AssetDockPaneId;
  draggingAssetDockPane: AssetDockPaneId | null;
  announcement: string;
  inspectorDirty: boolean;

  openPalette: (mode: Exclude<PaletteMode, null>) => void;
  closePalette: () => void;
  openContextMenu: (opts: {
    x: number;
    y: number;
    label: string;
    items: ContextMenuItem[];
    triggerEl?: HTMLElement | null;
  }) => void;
  closeContextMenu: (restoreFocus?: boolean) => void;
  requestFocus: (target: FocusTarget) => void;
  clearFocusRequest: () => void;
  setActivePane: (pane: DockPaneId) => void;
  setDraggingDockPane: (pane: DockPaneId | null) => void;
  setActiveAssetPane: (pane: AssetDockPaneId) => void;
  setDraggingAssetDockPane: (pane: AssetDockPaneId | null) => void;
  setInspectorDirty: (dirty: boolean) => void;
  announce: (msg: string) => void;
}

export const useUiOverlayStore = create<UiOverlayState>((set, get) => ({
  paletteMode: null,
  contextMenu: null,
  focusRequest: null,
  activePane: "blocks",
  draggingDockPane: null,
  activeAssetPane: "asset_stage",
  draggingAssetDockPane: null,
  announcement: "",
  inspectorDirty: false,

  openPalette: (mode) => set({ paletteMode: mode, contextMenu: null }),
  closePalette: () => set({ paletteMode: null }),

  openContextMenu: ({ x, y, label, items, triggerEl = null }) =>
    set({
      contextMenu: {
        x,
        y,
        label,
        items,
        triggerEl: triggerEl ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
      },
    }),

  closeContextMenu: (restoreFocus = true) => {
    const prev = get().contextMenu?.triggerEl;
    set({ contextMenu: null });
    if (restoreFocus && prev && prev.isConnected) {
      const region = prev.closest("[data-pane-region]");
      window.setTimeout(() => {
        const ae = document.activeElement;
        if (ae && ae !== document.body && ae !== document.documentElement) return;
        // The chosen item opened a modal, which places focus itself.
        const modal = document.querySelector('dialog[open], [aria-modal="true"]');
        if (modal && !modal.contains(prev)) return;
        if (prev.isConnected) prev.focus();
        // The item rebuilt its row (duplicate, delete): stay in the same pane.
        else if (region?.isConnected) region.querySelector<HTMLElement>("[data-pane-focus]")?.focus();
      }, 0);
    }
  },

  requestFocus: (target) =>
    set((s) => ({
      focusRequest: { target, token: (s.focusRequest?.token ?? 0) + 1 },
    })),

  clearFocusRequest: () => {
    if (get().focusRequest !== null) set({ focusRequest: null });
  },

  setActivePane: (pane) => {
    if (get().activePane !== pane) set({ activePane: pane });
  },

  setDraggingDockPane: (pane) => {
    if (get().draggingDockPane !== pane) set({ draggingDockPane: pane });
  },

  setActiveAssetPane: (pane) => {
    if (get().activeAssetPane !== pane) set({ activeAssetPane: pane });
  },

  setDraggingAssetDockPane: (pane) => {
    if (get().draggingAssetDockPane !== pane) set({ draggingAssetDockPane: pane });
  },

  setInspectorDirty: (dirty) => {
    if (get().inspectorDirty !== dirty) set({ inspectorDirty: dirty });
  },

  announce: (msg) => {
    set({ announcement: "" });
    window.setTimeout(() => set({ announcement: msg }), 10);
  },
}));
