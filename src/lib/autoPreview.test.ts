import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { create } from "zustand";
import { AUTO_PREVIEW_STEP_MS, type AutoPreviewState, startAutoPreview } from "./autoPreview";
import { parseScript } from "./renpyParser";

const SRC = 'label start:\n    "a"\n    "b"\n    "c"\n';

function setup() {
  const store = create<AutoPreviewState>((set) => ({
    autoPlaying: true,
    content: SRC,
    blocks: parseScript(SRC),
    cursorLine: 1,
    timelineScope: "file",
    timelineFilter: "all",
    setCursorLine: (cursorLine) => set({ cursorLine }),
    setAutoPlaying: (autoPlaying) => set({ autoPlaying }),
  }));
  return { store, stop: startAutoPreview(store) };
}

describe("auto preview playback", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("steps through the scene without a timeline and stops at the end", () => {
    const { store, stop } = setup();
    vi.advanceTimersByTime(AUTO_PREVIEW_STEP_MS);
    expect(store.getState()).toMatchObject({ cursorLine: 2, autoPlaying: true });
    vi.advanceTimersByTime(AUTO_PREVIEW_STEP_MS * 2);
    expect(store.getState()).toMatchObject({ cursorLine: 4, autoPlaying: true });
    vi.advanceTimersByTime(AUTO_PREVIEW_STEP_MS);
    expect(store.getState().autoPlaying).toBe(false);
    stop();
  });

  it("stops when the user moves the caret or edits", () => {
    const moved = setup();
    moved.store.getState().setCursorLine(3);
    expect(moved.store.getState().autoPlaying).toBe(false);
    moved.stop();

    const edited = setup();
    edited.store.setState({ content: `${SRC}#` });
    expect(edited.store.getState().autoPlaying).toBe(false);
    edited.stop();
  });

  it("no longer moves the cursor after cleanup", () => {
    const { store, stop } = setup();
    stop();
    vi.advanceTimersByTime(AUTO_PREVIEW_STEP_MS * 3);
    expect(store.getState().cursorLine).toBe(1);
  });
});
