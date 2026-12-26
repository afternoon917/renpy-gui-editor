import { create } from "zustand";

export const LAYOUT_STORAGE_KEY = "renpy-studio-layout-v1";

export const LAYOUT_DEFAULTS = {
  sidebarOpen: true,
  sidebarWidth: 248,
  inspectorOpen: true,
  inspectorWidth: 264,
  previewOpen: true,
  stageHeight: 224,
  blocksRatio: 42,
  consoleHeight: 176,
} as const;

export const LAYOUT_BOUNDS = {
  sidebarWidth: { min: 180, max: 420 },
  inspectorWidth: { min: 210, max: 440 },
  stageHeight: { min: 140, max: 440 },
  blocksRatio: { min: 22, max: 75 },
  consoleHeight: { min: 100, max: 360 },
} as const;

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export interface LayoutSnapshot {
  sidebarOpen: boolean;
  sidebarWidth: number;
  inspectorOpen: boolean;
  inspectorWidth: number;
  previewOpen: boolean;
  stageHeight: number;
  blocksRatio: number;
  consoleHeight: number;
}

function loadLayout(): LayoutSnapshot {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return { ...LAYOUT_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<LayoutSnapshot>;
    return {
      sidebarOpen: typeof parsed.sidebarOpen === "boolean" ? parsed.sidebarOpen : LAYOUT_DEFAULTS.sidebarOpen,
      sidebarWidth: clampNum(
        parsed.sidebarWidth ?? LAYOUT_DEFAULTS.sidebarWidth,
        LAYOUT_BOUNDS.sidebarWidth.min,
        LAYOUT_BOUNDS.sidebarWidth.max,
      ),
      inspectorOpen: typeof parsed.inspectorOpen === "boolean" ? parsed.inspectorOpen : LAYOUT_DEFAULTS.inspectorOpen,
      inspectorWidth: clampNum(
        parsed.inspectorWidth ?? LAYOUT_DEFAULTS.inspectorWidth,
        LAYOUT_BOUNDS.inspectorWidth.min,
        LAYOUT_BOUNDS.inspectorWidth.max,
      ),
      previewOpen: typeof parsed.previewOpen === "boolean" ? parsed.previewOpen : LAYOUT_DEFAULTS.previewOpen,
      stageHeight: clampNum(
        parsed.stageHeight ?? LAYOUT_DEFAULTS.stageHeight,
        LAYOUT_BOUNDS.stageHeight.min,
        LAYOUT_BOUNDS.stageHeight.max,
      ),
      blocksRatio: clampNum(
        parsed.blocksRatio ?? LAYOUT_DEFAULTS.blocksRatio,
        LAYOUT_BOUNDS.blocksRatio.min,
        LAYOUT_BOUNDS.blocksRatio.max,
      ),
      consoleHeight: clampNum(
        parsed.consoleHeight ?? LAYOUT_DEFAULTS.consoleHeight,
        LAYOUT_BOUNDS.consoleHeight.min,
        LAYOUT_BOUNDS.consoleHeight.max,
      ),
    };
  } catch {
    return { ...LAYOUT_DEFAULTS };
  }
}

function saveLayout(state: LayoutSnapshot): void {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

interface LayoutState extends LayoutSnapshot {
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (w: number) => void;
  toggleInspector: () => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorWidth: (w: number) => void;
  togglePreview: () => void;
  setPreviewOpen: (open: boolean) => void;
  setStageHeight: (h: number) => void;
  setBlocksRatio: (pct: number) => void;
  setConsoleHeight: (h: number) => void;
  resetLayout: () => void;
}

function pickSnapshot(s: LayoutState): LayoutSnapshot {
  return {
    sidebarOpen: s.sidebarOpen,
    sidebarWidth: s.sidebarWidth,
    inspectorOpen: s.inspectorOpen,
    inspectorWidth: s.inspectorWidth,
    previewOpen: s.previewOpen,
    stageHeight: s.stageHeight,
    blocksRatio: s.blocksRatio,
    consoleHeight: s.consoleHeight,
  };
}

export const useLayoutStore = create<LayoutState>((set, get) => {
  const commit = (partial: Partial<LayoutSnapshot>) => {
    set((s) => {
      const next: LayoutSnapshot = { ...pickSnapshot(s), ...partial };
      saveLayout(next);
      return next;
    });
  };

  return {
    ...loadLayout(),
    toggleSidebar: () => commit({ sidebarOpen: !get().sidebarOpen }),
    setSidebarOpen: (open) => commit({ sidebarOpen: open }),
    setSidebarWidth: (w) =>
      commit({ sidebarWidth: clampNum(w, LAYOUT_BOUNDS.sidebarWidth.min, LAYOUT_BOUNDS.sidebarWidth.max) }),
    toggleInspector: () => commit({ inspectorOpen: !get().inspectorOpen }),
    setInspectorOpen: (open) => commit({ inspectorOpen: open }),
    setInspectorWidth: (w) =>
      commit({ inspectorWidth: clampNum(w, LAYOUT_BOUNDS.inspectorWidth.min, LAYOUT_BOUNDS.inspectorWidth.max) }),
    togglePreview: () => commit({ previewOpen: !get().previewOpen }),
    setPreviewOpen: (open) => commit({ previewOpen: open }),
    setStageHeight: (h) =>
      commit({ stageHeight: clampNum(h, LAYOUT_BOUNDS.stageHeight.min, LAYOUT_BOUNDS.stageHeight.max) }),
    setBlocksRatio: (pct) =>
      commit({ blocksRatio: clampNum(pct, LAYOUT_BOUNDS.blocksRatio.min, LAYOUT_BOUNDS.blocksRatio.max) }),
    setConsoleHeight: (h) =>
      commit({ consoleHeight: clampNum(h, LAYOUT_BOUNDS.consoleHeight.min, LAYOUT_BOUNDS.consoleHeight.max) }),
    resetLayout: () => commit({ ...LAYOUT_DEFAULTS }),
  };
});
