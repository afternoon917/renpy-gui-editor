import { useEffect, useMemo, useRef, useState } from "react";
import { isImeComposing, isTextInputElement } from "../lib/a11y";
import { buildTimelineData, type TimelineFlag } from "../lib/timeline";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";

export function SceneTimeline() {
  const {
    blocks,
    cursorLine,
    timelineScope,
    timelineFilter,
    autoPlaying,
    setCursorLine,
    setTimelineScope,
    setTimelineFilter,
    setAutoPlaying,
  } = useEditorStore();

  const togglePane = useLayoutStore((s) => s.togglePane);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const focusRequest = useUiOverlayStore((s) => s.focusRequest);
  const announce = useUiOverlayStore((s) => s.announce);

  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [hovered, setHovered] = useState<TimelineFlag | null>(null);

  useEffect(() => {
    if (focusRequest?.target === "timeline") {
      trackRef.current?.focus();
      useUiOverlayStore.getState().clearFocusRequest();
    }
  }, [focusRequest]);

  useEffect(() => {
    setHovered(null);
  }, [cursorLine]);

  const data = useMemo(
    () => buildTimelineData(blocks, cursorLine, timelineScope, timelineFilter),
    [blocks, cursorLine, timelineScope, timelineFilter],
  );

  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return; // Allow Ctrl+Wheel UI Scale!
      e.preventDefault();
      const forward = e.deltaY > 0 || e.deltaX > 0;
      const d = dataRef.current;
      const state = useEditorStore.getState();
      if (e.shiftKey) {
        state.setCursorLine(
          forward
            ? Math.min(d.rangeEndLine, state.cursorLine + 1)
            : Math.max(d.rangeStartLine, state.cursorLine - 1),
        );
      } else {
        const pool = d.flags;
        if (forward) {
          const next = pool.find((f) => f.line > state.cursorLine);
          if (next) state.setCursorLine(next.line);
        } else {
          const prev = [...pool].reverse().find((f) => f.line < state.cursorLine);
          if (prev) state.setCursorLine(prev.line);
          else if (pool[0]) state.setCursorLine(pool[0].line);
        }
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const playheadPct = useMemo(() => {
    const span = Math.max(1, data.rangeEndLine - data.rangeStartLine);
    return Math.max(0, Math.min(100, ((cursorLine - data.rangeStartLine) / span) * 100));
  }, [cursorLine, data.rangeStartLine, data.rangeEndLine]);

  useEffect(() => {
    const el = viewport.current;
    if (!el || draggingRef.current) return;
    el.scrollLeft = (playheadPct / 100) * el.scrollWidth - el.clientWidth / 2;
  }, [zoom, playheadPct]);

  // Auto-preview playback stepping through timeline flags every 1.4s
  useEffect(() => {
    if (!autoPlaying) return;
    const timer = window.setInterval(() => {
      const state = useEditorStore.getState();
      const nextFlag = data.flags.find((f) => f.line > state.cursorLine);
      if (nextFlag) state.setCursorLine(nextFlag.line);
      else state.setAutoPlaying(false);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [autoPlaying, data.flags]);

  const scrubAtClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const targetLine = Math.round(data.rangeStartLine + ratio * (data.rangeEndLine - data.rangeStartLine));
    setCursorLine(targetLine);
  };

  const jumpPrevFlag = (visualOnly = false) => {
    const cur = useEditorStore.getState().cursorLine;
    const pool = visualOnly ? data.flags.filter((f) => f.isVisualTransition) : data.flags;
    const prev = [...pool].reverse().find((f) => f.line < cur);
    if (prev) setCursorLine(prev.line);
    else if (pool[0]) setCursorLine(pool[0].line);
  };

  const jumpNextFlag = (visualOnly = false) => {
    const cur = useEditorStore.getState().cursorLine;
    const pool = visualOnly ? data.flags.filter((f) => f.isVisualTransition) : data.flags;
    const next = pool.find((f) => f.line > cur);
    if (next) setCursorLine(next.line);
  };

  const cycleFilter = () => {
    const order: ("all" | "visual" | "dialogue")[] = ["all", "visual", "dialogue"];
    const next = order[(order.indexOf(timelineFilter) + 1) % order.length];
    setTimelineFilter(next);
    announce(`타임라인 필터: ${next === "all" ? "전체 플래그" : next === "visual" ? "시각 전환만" : "대사+전환"}`);
  };

  const toggleScope = () => {
    const next = timelineScope === "file" ? "label" : "file";
    setTimelineScope(next);
    announce(`타임라인 범위: ${next === "file" ? "파일 전체" : "현재 라벨"}`);
  };

  const activeFlag = useMemo(() => {
    return data.flags.find((f) => cursorLine >= f.line && cursorLine <= f.endLine) ?? null;
  }, [data.flags, cursorLine]);

  const visualFlags = data.flags.filter((f) => f.isVisualTransition);
  const lowerFlags = data.flags.filter((f) => !f.isVisualTransition);
  const displayInfo = hovered ?? activeFlag;

  const onTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = useEditorStore.getState().cursorLine;

    // v0.5: Left/Right move between events (flags); Shift+Left/Right step ±1 line; Up/Down jump visual transitions
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) setCursorLine(Math.max(data.rangeStartLine, cur - 1));
      else jumpPrevFlag(false);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) setCursorLine(Math.min(data.rangeEndLine, cur + 1));
      else jumpNextFlag(false);
    } else if (e.key === "ArrowUp" || e.key === "PageDown") {
      e.preventDefault();
      e.stopPropagation();
      jumpPrevFlag(true);
    } else if (e.key === "ArrowDown" || e.key === "PageUp") {
      e.preventDefault();
      e.stopPropagation();
      jumpNextFlag(true);
    } else if (e.key === "Home") {
      e.preventDefault();
      e.stopPropagation();
      setCursorLine(data.rangeStartLine);
    } else if (e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      setCursorLine(data.rangeEndLine);
    } else if (e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      setAutoPlaying(!useEditorStore.getState().autoPlaying);
    } else if (e.key.toLowerCase() === "s" && !isTextInputElement(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      toggleScope();
    } else if (e.key.toLowerCase() === "v" && !isTextInputElement(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      cycleFilter();
    } else if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
      e.preventDefault();
      const rect = trackRef.current?.getBoundingClientRect();
      openTimelineMenu(rect ? rect.left + 80 : 120, rect ? rect.bottom : 260, trackRef.current);
    }
  };

  const openTimelineMenu = (x: number, y: number, triggerEl?: HTMLElement | null, flag?: TimelineFlag) => {
    openContextMenu({
      x,
      y,
      label: flag ? `플래그 L${flag.line} 메뉴` : "타임라인 메뉴",
      triggerEl,
      items: [
        ...(flag
          ? [
              {
                id: "tl-flag-go",
                label: `이 플래그로 이동 (L${flag.line} · ${flag.title})`,
                icon: flag.icon,
                onSelect: () => setCursorLine(flag.line),
              },
              {
                id: "tl-flag-edit",
                label: "속성에서 편집",
                icon: "wrench" as const,
                onSelect: () => {
                  setCursorLine(flag.line);
                  useLayoutStore.getState().ensurePaneVisible("inspector");
                  window.setTimeout(() => useUiOverlayStore.getState().requestFocus("inspector"), 20);
                },
              },
              { type: "separator" as const },
            ]
          : []),
        { id: "tl-prev", label: "이전 이벤트로 이동", shortcut: "←", icon: "resultset_previous", onSelect: () => jumpPrevFlag(false) },
        { id: "tl-next", label: "다음 이벤트로 이동", shortcut: "→", icon: "resultset_next", onSelect: () => jumpNextFlag(false) },
        {
          id: "tl-line-prev",
          label: "이전 줄 (-1줄)",
          shortcut: "Shift+←",
          icon: "arrow_left",
          onSelect: () => setCursorLine(Math.max(data.rangeStartLine, useEditorStore.getState().cursorLine - 1)),
        },
        {
          id: "tl-line-next",
          label: "다음 줄 (+1줄)",
          shortcut: "Shift+→",
          icon: "arrow_right",
          onSelect: () => setCursorLine(Math.min(data.rangeEndLine, useEditorStore.getState().cursorLine + 1)),
        },
        { id: "tl-vprev", label: "이전 시각 전환 이동", shortcut: "↑", icon: "flag_green", onSelect: () => jumpPrevFlag(true) },
        { id: "tl-vnext", label: "다음 시각 전환 이동", shortcut: "↓", icon: "flag_blue", onSelect: () => jumpNextFlag(true) },
        { id: "tl-home", label: "범위 처음으로 이동", shortcut: "Home", onSelect: () => setCursorLine(data.rangeStartLine) },
        { id: "tl-end", label: "범위 끝으로 이동", shortcut: "End", onSelect: () => setCursorLine(data.rangeEndLine) },
        {
          id: "tl-play",
          label: autoPlaying ? "자동 미리보기 정지" : "자동 미리보기 재생",
          shortcut: "Space",
          icon: autoPlaying ? "control_pause_blue" : "control_play_blue",
          onSelect: () => setAutoPlaying(!autoPlaying),
        },
        { type: "separator" },
        { id: "tl-scope-file", label: "범위: 파일 전체 (S)", checked: timelineScope === "file", onSelect: () => setTimelineScope("file") },
        { id: "tl-scope-label", label: "범위: 현재 라벨 (S)", checked: timelineScope === "label", onSelect: () => setTimelineScope("label") },
        { type: "separator" },
        { id: "tl-filter-all", label: "필터: 전체 플래그 (V)", checked: timelineFilter === "all", onSelect: () => setTimelineFilter("all") },
        { id: "tl-filter-visual", label: "필터: 시각 전환만 (V)", checked: timelineFilter === "visual", onSelect: () => setTimelineFilter("visual") },
        { id: "tl-filter-dlg", label: "필터: 대사+전환 (V)", checked: timelineFilter === "dialogue", onSelect: () => setTimelineFilter("dialogue") },
        { type: "separator" },
        { id: "tl-preview-toggle", label: "장면 미리보기 표시/숨기기", shortcut: "Ctrl+Alt+P", icon: "eye", onSelect: () => togglePane("preview") },
      ],
    });
  };

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        openTimelineMenu(e.clientX, e.clientY, trackRef.current);
      }}
      className="timeline-body w-full h-full min-h-0 bg-[var(--ui-surface)] px-2 select-none flex flex-col gap-0.5 overflow-auto"
    >
      {/* Compact control strip */}
      <div className="timeline-controls flex items-center justify-between gap-1 text-[11px] min-w-0 shrink-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-1.5 py-0.5 win98-inset text-[9.5px] font-mono leading-none">
            L{cursorLine} / {data.rangeEndLine}
          </span>
        </div>

        <div className="flex-1 min-w-[60px] flex justify-center overflow-hidden">
          {displayInfo && (
            <div className="px-1.5 py-0.5 ui-tip text-[10px] truncate max-w-full leading-none">
              <b>L{displayInfo.line}</b> [{displayInfo.title}] {displayInfo.detail}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button className="win98-btn-compact" title="타임라인 축소" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>−</button>
          <button className="win98-btn-compact" title="전체 맞춤" onClick={() => setZoom(1)}>{zoom}×</button>
          <button className="win98-btn-compact" title="타임라인 확대" disabled={zoom >= 16} onClick={() => setZoom(zoom * 2)}>+</button>
          <button
            type="button"
            className="win98-btn-compact !min-h-[20px] !px-1.5"
            onClick={() => jumpPrevFlag(false)}
            aria-label="이전 이벤트로 이동"
            title="이전 이벤트 (← / 휠 ↑)"
          >
            <SilkIcon name="resultset_previous" size={11} />
          </button>
          <button
            type="button"
            className={`win98-btn-compact !min-h-[20px] !px-1.5 ${autoPlaying ? "is-active" : ""}`}
            onClick={() => setAutoPlaying(!autoPlaying)}
            aria-label={autoPlaying ? "자동 미리보기 정지" : "자동 미리보기 재생"}
            title={autoPlaying ? "정지 (Space)" : "자동 미리보기 (Space)"}
          >
            <SilkIcon name={autoPlaying ? "control_pause_blue" : "control_play_blue"} size={11} />
          </button>
          <button
            type="button"
            className="win98-btn-compact !min-h-[20px] !px-1.5"
            onClick={() => jumpNextFlag(false)}
            aria-label="다음 이벤트로 이동"
            title="다음 이벤트 (→ / 휠 ↓)"
          >
            <SilkIcon name="resultset_next" size={11} />
          </button>

          <select
            aria-label="타임라인 범위"
            value={timelineScope}
            onChange={(e) => setTimelineScope(e.target.value as "label" | "file")}
            className="h-[22px] pl-1 pr-5 min-w-[88px] w-auto shrink-0 text-[10.5px] leading-none"
            title="범위 전환 (S)"
          >
            <option value="file">파일 전체</option>
            <option value="label">현재 라벨</option>
          </select>

          <select
            aria-label="타임라인 플래그 필터"
            value={timelineFilter}
            onChange={(e) => setTimelineFilter(e.target.value as "all" | "visual" | "dialogue")}
            className="h-[22px] pl-1 pr-5 min-w-[98px] w-auto shrink-0 text-[10.5px] leading-none"
            title="필터 순환 (V)"
          >
            <option value="all">전체 플래그</option>
            <option value="visual">시각 전환</option>
            <option value="dialogue">대사+전환</option>
          </select>
        </div>
      </div>

      <div ref={viewport} className="overflow-x-auto overflow-y-hidden shrink-0 py-0.5" style={{ scrollbarWidth: "thin" }}>
      <div
        ref={trackRef}
        style={{ width: `calc(${zoom * 100}% - 12px)`, marginInline: 6 }}
        role="slider"
        tabIndex={0}
        data-pane-focus
        aria-label="장면 타임라인 스크러버"
        aria-valuemin={data.rangeStartLine}
        aria-valuemax={data.rangeEndLine}
        aria-valuenow={cursorLine}
        aria-valuetext={`${data.scopeLabel}, ${cursorLine}번 줄${activeFlag ? `, ${activeFlag.title}` : ""}`}
        title="←/→: 이벤트 이동 · Shift+←/→: 1줄 · ↑/↓: 시각 전환 · Space: 재생 · S: 범위 · V: 필터"
        onKeyDown={onTrackKeyDown}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openTimelineMenu(e.clientX, e.clientY, e.currentTarget);
        }}
        className="relative h-[38px] shrink-0 win98-inset overflow-visible cursor-ew-resize mx-0.5 ui-focus-inset touch-pan-y"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest("[data-flag-pin='1']")) return;
          draggingRef.current = true;
          if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus();
          scrubAtClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          scrubAtClientX(e.clientX);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        onLostPointerCapture={() => {
          draggingRef.current = false;
        }}
      >
        <div className="absolute inset-x-[2px] bottom-[1px] h-[11px] overflow-hidden flex">
          {data.sceneBands.map((band, i) => (
            <div
              key={`${band.spec}-${i}`}
              style={{
                position: "absolute",
                left: `${band.startPct}%`,
                width: `${band.widthPct}%`,
                backgroundColor: band.color,
              }}
              className="timeline-band h-full border-r border-white/60 flex items-center px-1 overflow-hidden"
              title={`${band.spec} (L${band.startLine}–L${band.endLine})`}
            >
              <span className="text-[9px] leading-none text-white font-bold truncate drop-shadow">{band.spec}</span>
            </div>
          ))}
        </div>

        {lowerFlags.map((flag) => {
          const active = cursorLine >= flag.line && cursorLine <= flag.endLine;
          return (
            <button
              key={flag.id}
              data-flag-pin="1"
              type="button"
              tabIndex={-1}
              onClick={() => setCursorLine(flag.line)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openTimelineMenu(e.clientX, e.clientY, e.currentTarget, flag);
              }}
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch") setHovered(flag);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== "touch") setHovered((cur) => (cur?.id === flag.id ? null : cur));
              }}
              style={{ left: `${flag.pct}%`, backgroundColor: active ? "#ff3b30" : flag.color }}
              className="win98-plain-btn absolute bottom-[14px] -translate-x-1/2 w-[3px] h-[7px] opacity-80 hover:opacity-100 hover:w-[5px] z-10"
              title={`L${flag.line} · ${flag.title}: ${flag.detail}`}
            />
          );
        })}

        {visualFlags.map((flag) => {
          const active = cursorLine >= flag.line && cursorLine <= flag.endLine;
          return (
            <button
              key={flag.id}
              data-flag-pin="1"
              type="button"
              tabIndex={-1}
              onClick={() => setCursorLine(flag.line)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openTimelineMenu(e.clientX, e.clientY, e.currentTarget, flag);
              }}
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch") setHovered(flag);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== "touch") setHovered((cur) => (cur?.id === flag.id ? null : cur));
              }}
              style={{ left: `${flag.pct}%` }}
              className={`win98-plain-btn absolute top-[1px] -translate-x-1/2 z-20 flex flex-col items-center hover:transition-transform ${
                active ? "scale-110 z-30" : "hover:scale-110 hover:z-30"
              }`}
              title={`L${flag.line} · ${flag.title}: ${flag.detail}`}
            >
              <SilkIcon name={flag.icon} size={12} />
              <span className="w-[1px] h-[8px]" style={{ backgroundColor: active ? "#ff3b30" : flag.color }} />
            </button>
          );
        })}

        <div
          style={{ left: `${playheadPct}%` }}
          className="absolute inset-y-[1px] -translate-x-1/2 w-[2px] bg-[#ff3b30] pointer-events-none z-40"
        >
          <div className="w-[8px] h-[5px] bg-[#ff3b30] border border-[#000000] -ml-[3px]" />
        </div>
      </div>
      </div>
    </div>
  );
}
