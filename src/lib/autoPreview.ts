import { buildTimelineData, type TimelineFilter, type TimelineScope } from "./timeline";
import type { ScriptBlock } from "./types";

export const AUTO_PREVIEW_STEP_MS = 1400;

export interface AutoPreviewState {
  autoPlaying: boolean;
  content: string;
  blocks: ScriptBlock[];
  cursorLine: number;
  timelineScope: TimelineScope;
  timelineFilter: TimelineFilter;
  setCursorLine: (line: number) => void;
  setAutoPlaying: (playing: boolean) => void;
}

export interface AutoPreviewStore {
  getState: () => AutoPreviewState;
  subscribe: (listener: (state: AutoPreviewState, prev: AutoPreviewState) => void) => () => void;
}

/**
 * Step the cursor through timeline flags while playing. Any edit or cursor move that did not
 * come from this timer means the user took over, so playback stops.
 */
export function startAutoPreview(store: AutoPreviewStore): () => void {
  let stepping = false;
  const timer = setInterval(() => {
    const s = store.getState();
    const { flags } = buildTimelineData(s.blocks, s.cursorLine, s.timelineScope, s.timelineFilter);
    const next = flags.find((f) => f.line > s.cursorLine);
    if (!next) {
      s.setAutoPlaying(false);
      return;
    }
    stepping = true;
    try {
      s.setCursorLine(next.line);
    } finally {
      stepping = false;
    }
  }, AUTO_PREVIEW_STEP_MS);
  const unsubscribe = store.subscribe((s, prev) => {
    if (stepping || !s.autoPlaying) return;
    if (s.content !== prev.content || s.cursorLine !== prev.cursorLine) s.setAutoPlaying(false);
  });
  return () => {
    clearInterval(timer);
    unsubscribe();
  };
}
