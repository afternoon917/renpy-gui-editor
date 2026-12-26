import { create } from "zustand";
import type { SilkIconName } from "../components/SilkIcon";

export type PaletteMode = null | "commands" | "files" | "line";
export type FocusTarget = "code" | "code-search" | "code-replace" | "inspector" | "blocks" | "sidebar" | "timeline";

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
  announcement: string;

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
  announce: (msg: string) => void;
}

export const useUiOverlayStore = create<UiOverlayState>((set, get) => ({
  paletteMode: null,
  contextMenu: null,
  focusRequest: null,
  announcement: "",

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
      window.setTimeout(() => {
        if (prev.isConnected) prev.focus();
      }, 0);
    }
  },

  requestFocus: (target) =>
    set((s) => ({
      focusRequest: { target, token: (s.focusRequest?.token ?? 0) + 1 },
    })),

  announce: (msg) => {
    // Toggle through empty string briefly so identical consecutive messages are re-announced
    set({ announcement: "" });
    window.setTimeout(() => set({ announcement: msg }), 10);
  },
}));
