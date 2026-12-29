import { create } from "zustand";
import {
  activatePaneInTabs,
  addPane,
  cloneDockTree,
  detachTab,
  type DockDropZone,
  type DockNode,
  type DockPaneId,
  equalizeSplit,
  hasPane,
  listVisiblePanes,
  movePane,
  removePane,
  resizeSplit,
  setActiveTabInGroup,
  validateDockTree,
} from "../lib/dockLayout";
import {
  buildDefaultDockTree,
  type CustomLayoutPreset,
  getBuiltinPreset,
} from "../lib/dockPresets";
import { applyUiScale, clampUiScale, UI_SCALE_DEFAULT } from "../lib/uiScale";

export const LAYOUT_STORAGE_KEY = "renpy-studio-layout-v2";
export const CUSTOM_PRESETS_KEY = "renpy-studio-custom-presets-v1";

interface PersistedLayout {
  dockTree: DockNode;
  activePresetId: string | null;
  uiScale: number;
}

function loadPersistedLayout(): PersistedLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) {
      return { dockTree: buildDefaultDockTree(), activePresetId: "studio", uiScale: UI_SCALE_DEFAULT };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedLayout>;
    const validTree = validateDockTree(parsed.dockTree) ?? buildDefaultDockTree();
    return {
      dockTree: validTree,
      activePresetId:
        typeof parsed.activePresetId === "string"
          ? parsed.activePresetId === "tablet-16x10"
            ? "compact"
            : parsed.activePresetId
          : null,
      uiScale: clampUiScale(typeof parsed.uiScale === "number" ? parsed.uiScale : UI_SCALE_DEFAULT),
    };
  } catch {
    return { dockTree: buildDefaultDockTree(), activePresetId: "studio", uiScale: UI_SCALE_DEFAULT };
  }
}

function savePersistedLayout(state: PersistedLayout): void {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function loadCustomPresets(): CustomLayoutPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: CustomLayoutPreset[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Partial<CustomLayoutPreset>;
      const validTree = validateDockTree(obj.tree);
      if (typeof obj.id === "string" && typeof obj.name === "string" && validTree) {
        out.push({
          id: obj.id,
          name: obj.name,
          tree: validTree,
          uiScale: clampUiScale(typeof obj.uiScale === "number" ? obj.uiScale : UI_SCALE_DEFAULT),
          createdAt: typeof obj.createdAt === "number" ? obj.createdAt : Date.now(),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function saveCustomPresets(list: CustomLayoutPreset[]): void {
  try {
    localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

interface LayoutState {
  wrapLines: boolean;
  toggleWrap: () => void;
  dockTree: DockNode;
  activePresetId: string | null;
  maximizedPane: DockPaneId | null;
  customPresets: CustomLayoutPreset[];
  uiScale: number;

  applyPreset: (presetId: string) => void;
  applyDefaultPresetIfUnset: (presetId: string) => void;
  saveCustomPreset: (name: string) => CustomLayoutPreset | null;
  deleteCustomPreset: (id: string) => void;

  moveDockPane: (source: DockPaneId, target: DockPaneId, zone: DockDropZone) => void;
  detachDockTab: (pane: DockPaneId, direction?: "right" | "bottom") => void;
  togglePane: (pane: DockPaneId) => void;
  ensurePaneVisible: (pane: DockPaneId) => void;
  closePane: (pane: DockPaneId) => void;
  resizeDockSplit: (splitId: string, dividerIdx: number, nextFirstPct: number) => void;
  equalizeDockSplit: (splitId: string) => void;
  setActiveDockTab: (groupId: string, pane: DockPaneId) => void;
  toggleMaximizePane: (pane: DockPaneId) => void;
  setMaximizedPane: (pane: DockPaneId | null) => void;
  setEditorLayoutMode: (mode: "split" | "blocks" | "code") => void;

  setUiScale: (scale: number) => void;
  stepUiScale: (delta: number) => void;
  resetUiScale: () => void;
  resetLayout: () => void;
}

const initial = loadPersistedLayout();

export const useLayoutStore = create<LayoutState>((set, get) => {
  const persistCurrent = (nextTree: DockNode, nextPresetId: string | null, nextScale: number) => {
    savePersistedLayout({ dockTree: nextTree, activePresetId: nextPresetId, uiScale: nextScale });
  };

  const commitTree = (nextTree: DockNode, nextPresetId: string | null = null, nextMax: DockPaneId | null = get().maximizedPane) => {
    const validMax = nextMax && hasPane(nextTree, nextMax) ? nextMax : null;
    persistCurrent(nextTree, nextPresetId, get().uiScale);
    set({ dockTree: nextTree, activePresetId: nextPresetId, maximizedPane: validMax });
  };

  return {
    wrapLines: true,
    toggleWrap: () => set(s => ({ wrapLines: !s.wrapLines })),
    dockTree: initial.dockTree,
    activePresetId: initial.activePresetId,
    maximizedPane: null,
    customPresets: loadCustomPresets(),
    uiScale: initial.uiScale,

    applyPreset: (presetId) => {
      const builtin = getBuiltinPreset(presetId);
      if (builtin) {
        const tree = builtin.build();
        persistCurrent(tree, builtin.id, get().uiScale);
        set({ dockTree: tree, activePresetId: builtin.id, maximizedPane: null });
        return;
      }
      const custom = get().customPresets.find((p) => p.id === presetId);
      if (custom) {
        const tree = cloneDockTree(custom.tree);
        const scale = clampUiScale(custom.uiScale);
        persistCurrent(tree, custom.id, scale);
        void applyUiScale(scale);
        set({ dockTree: tree, activePresetId: custom.id, uiScale: scale, maximizedPane: null });
      }
    },

    applyDefaultPresetIfUnset: (presetId) => {
      try {
        if (localStorage.getItem(LAYOUT_STORAGE_KEY) !== null) return;
      } catch {
        return;
      }
      get().applyPreset(presetId);
    },

    saveCustomPreset: (rawName) => {
      const name = rawName.trim();
      if (!name) return null;
      const preset: CustomLayoutPreset = {
        id: `custom-${Date.now().toString(36)}`,
        name: name.slice(0, 32),
        tree: cloneDockTree(get().dockTree),
        uiScale: get().uiScale,
        createdAt: Date.now(),
      };
      const nextList = [...get().customPresets, preset];
      saveCustomPresets(nextList);
      persistCurrent(get().dockTree, preset.id, get().uiScale);
      set({ customPresets: nextList, activePresetId: preset.id });
      return preset;
    },

    deleteCustomPreset: (id) => {
      const nextList = get().customPresets.filter((p) => p.id !== id);
      saveCustomPresets(nextList);
      const nextActive = get().activePresetId === id ? null : get().activePresetId;
      persistCurrent(get().dockTree, nextActive, get().uiScale);
      set({ customPresets: nextList, activePresetId: nextActive });
    },

    moveDockPane: (source, target, zone) => {
      const next = movePane(get().dockTree, source, target, zone);
      if (next !== get().dockTree) {
        commitTree(next, null, null);
      }
    },

    detachDockTab: (pane, direction = "right") => {
      const next = detachTab(get().dockTree, pane, direction);
      if (next !== get().dockTree) {
        commitTree(next, null, null);
      }
    },

    togglePane: (pane) => {
      const tree = get().dockTree;
      if (hasPane(tree, pane)) {
        const visible = listVisiblePanes(tree);
        if (visible.length <= 1) return;
        const removed = removePane(tree, pane);
        if (removed) commitTree(removed, null, get().maximizedPane === pane ? null : get().maximizedPane);
      } else {
        commitTree(addPane(tree, pane), null, null);
      }
    },

    ensurePaneVisible: (pane) => {
      const tree = get().dockTree;
      const next = hasPane(tree, pane) ? activatePaneInTabs(tree, pane) : addPane(tree, pane);
      const nextMax = get().maximizedPane === pane ? get().maximizedPane : null;
      if (next !== tree || nextMax !== get().maximizedPane) {
        commitTree(next, next !== tree ? null : get().activePresetId, nextMax);
      }
    },

    closePane: (pane) => {
      const tree = get().dockTree;
      if (listVisiblePanes(tree).length <= 1) return;
      const removed = removePane(tree, pane);
      if (removed) commitTree(removed, null, get().maximizedPane === pane ? null : get().maximizedPane);
    },

    resizeDockSplit: (splitId, dividerIdx, nextFirstPct) => {
      const next = resizeSplit(get().dockTree, splitId, dividerIdx, nextFirstPct);
      if (next !== get().dockTree) {
        commitTree(next, null, get().maximizedPane);
      }
    },

    equalizeDockSplit: (splitId) => {
      const next = equalizeSplit(get().dockTree, splitId);
      if (next !== get().dockTree) {
        commitTree(next, null, get().maximizedPane);
      }
    },

    setActiveDockTab: (groupId, pane) => {
      const next = setActiveTabInGroup(get().dockTree, groupId, pane);
      if (next !== get().dockTree) {
        persistCurrent(next, get().activePresetId, get().uiScale);
        set({ dockTree: next });
      }
    },

    toggleMaximizePane: (pane) => {
      const cur = get().maximizedPane;
      if (cur === pane) {
        set({ maximizedPane: null });
      } else if (hasPane(get().dockTree, pane)) {
        set({ maximizedPane: pane });
      }
    },

    setMaximizedPane: (pane) => set({ maximizedPane: pane }),

    setEditorLayoutMode: (mode) => {
      let tree = get().dockTree;
      if (mode === "split") {
        if (!hasPane(tree, "blocks")) tree = addPane(tree, "blocks");
        if (!hasPane(tree, "code")) tree = addPane(tree, "code");
      } else if (mode === "blocks") {
        if (!hasPane(tree, "blocks")) tree = addPane(tree, "blocks");
        if (hasPane(tree, "code") && listVisiblePanes(tree).length > 1) {
          tree = removePane(tree, "code") ?? tree;
        }
      } else if (mode === "code") {
        if (!hasPane(tree, "code")) tree = addPane(tree, "code");
        if (hasPane(tree, "blocks") && listVisiblePanes(tree).length > 1) {
          tree = removePane(tree, "blocks") ?? tree;
        }
      }
      commitTree(tree, null, null);
    },

    setUiScale: (scale) => {
      const clamped = clampUiScale(scale);
      persistCurrent(get().dockTree, get().activePresetId, clamped);
      void applyUiScale(clamped);
      set({ uiScale: clamped });
    },

    stepUiScale: (delta) => {
      get().setUiScale(get().uiScale + delta);
    },

    resetUiScale: () => {
      get().setUiScale(UI_SCALE_DEFAULT);
    },

    resetLayout: () => {
      const tree = buildDefaultDockTree();
      persistCurrent(tree, "studio", get().uiScale);
      set({ dockTree: tree, activePresetId: "studio", maximizedPane: null });
    },
  };
});
