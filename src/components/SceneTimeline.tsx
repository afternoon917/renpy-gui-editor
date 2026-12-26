import { useEffect, useMemo, useRef, useState } from "react";
import { isImeComposing } from "../lib/a11y";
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

  const previewOpen = useLayoutStore((s) => s.previewOpen);
  const togglePreview = useLayoutStore((s) => s.togglePreview);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const focusRequest = useUiOverlayStore((s) => s.focusRequest);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [hovered, setHovered] = useState<TimelineFlag | null>(null);

  useEffect(() => {
    if (focusRequest?.target === "timeline") {
      trackRef.current?.focus();
    }
  }, [focusRequest]);

  const data = useMemo(
    () => buildTimelineData(blocks, cursorLine, timelineScope, timelineFilter),
    [blocks, cursorLine, timelineScope, timelineFilter],
  );

  const playheadPct = useMemo(() => {
    const span = Math.max(1, data.rangeEndLine - data.rangeStartLine);
    return Math.max(0, Math.min(100, ((cursorLine - data.rangeStartLine) / span) * 100));
  }, [cursorLine, data.rangeStartLine, data.rangeEndLine]);

  // Auto-preview playback stepping through timeline flags every 1.4s
  useEffect(() => {
    if (!autoPlaying) return;
    const timer = window.setInterval(() => {
      const state = useEditorStore.getState();
      const nextFlag = data.flags.find((f) => f.line > state.cursorLine);
      if (nextFlag) {
        state.setCursorLine(nextFlag.line);
      } else {
        state.setAutoPlaying(false);
      }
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

  const jumpPrevFlag = () => {
    const cur = useEditorStore.getState().cursorLine;
    const prev = [...data.flags].reverse().find((f) => f.line < cur);
    if (prev) setCursorLine(prev.line);
    else if (data.flags[0]) setCursorLine(data.flags[0].line);
  };

  const jumpNextFlag = () => {
    const cur = useEditorStore.getState().cursorLine;
    const next = data.flags.find((f) => f.line > cur);
    if (next) setCursorLine(next.line);
  };

  const activeFlag = useMemo(() => {
    return data.flags.find((f) => cursorLine >= f.line && cursorLine <= f.endLine) ?? null;
  }, [data.flags, cursorLine]);

  const visualFlags = data.flags.filter((f) => f.isVisualTransition);
  const lowerFlags = data.flags.filter((f) => !f.isVisualTransition);
  const displayInfo = hovered ?? activeFlag;

  const onTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    const cur = useEditorStore.getState().cursorLine;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) jumpPrevFlag();
      else setCursorLine(Math.max(data.rangeStartLine, cur - 1));
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) jumpNextFlag();
      else setCursorLine(Math.min(data.rangeEndLine, cur + 1));
    } else if (e.key === "PageDown") {
      e.preventDefault();
      e.stopPropagation();
      jumpPrevFlag();
    } else if (e.key === "PageUp") {
      e.preventDefault();
      e.stopPropagation();
      jumpNextFlag();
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
    } else if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
      e.preventDefault();
      const rect = trackRef.current?.getBoundingClientRect();
      openTimelineMenu(rect ? rect.left + 80 : 120, rect ? rect.bottom : 260, trackRef.current);
    }
  };

  const openTimelineMenu = (x: number, y: number, triggerEl?: HTMLElement | null) => {
    openContextMenu({
      x,
      y,
      label: "타임라인 메뉴",
      triggerEl,
      items: [
        { id: "tl-prev", label: "이전 플래그로 이동", shortcut: "Shift+←", icon: "resultset_previous", onSelect: jumpPrevFlag },
        { id: "tl-next", label: "다음 플래그로 이동", shortcut: "Shift+→", icon: "resultset_next", onSelect: jumpNextFlag },
        {
          id: "tl-play",
          label: autoPlaying ? "자동 미리보기 정지" : "자동 미리보기 재생",
          shortcut: "Space",
          icon: autoPlaying ? "control_pause_blue" : "control_play_blue",
          onSelect: () => setAutoPlaying(!autoPlaying),
        },
        { type: "separator" },
        { id: "tl-scope-file", label: "범위: 파일 전체", checked: timelineScope === "file", onSelect: () => setTimelineScope("file") },
        { id: "tl-scope-label", label: "범위: 현재 라벨", checked: timelineScope === "label", onSelect: () => setTimelineScope("label") },
        { type: "separator" },
        { id: "tl-filter-all", label: "필터: 전체 플래그", checked: timelineFilter === "all", onSelect: () => setTimelineFilter("all") },
        { id: "tl-filter-visual", label: "필터: 시각 전환만", checked: timelineFilter === "visual", onSelect: () => setTimelineFilter("visual") },
        { id: "tl-filter-dlg", label: "필터: 대사+전환", checked: timelineFilter === "dialogue", onSelect: () => setTimelineFilter("dialogue") },
        { type: "separator" },
        {
          id: "tl-preview-toggle",
          label: previewOpen ? "16:9 장면 프리뷰 접기" : "16:9 장면 프리뷰 펼치기",
          shortcut: "Ctrl+Alt+P",
          icon: "eye",
          onSelect: togglePreview,
        },
      ],
    });
  };

  return (
    <div className="shrink-0 win98-panel px-2 py-1 select-none flex flex-col gap-1">
      {/* Compact single control strip */}
      <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            className={`win98-btn-compact !min-h-[20px] !px-1.5 ${previewOpen ? "is-active" : ""}`}
            onClick={togglePreview}
            aria-label={previewOpen ? "장면 프리뷰 접기" : "장면 프리뷰 펼치기"}
            aria-pressed={previewOpen}
            title="16:9 장면 프리뷰 접기/펼치기 (Ctrl+Alt+P)"
          >
            <SilkIcon name="eye" size={12} />
          </button>
          <span className="font-bold text-[var(--ui-accent)] inline-flex items-center gap-1">
            <SilkIcon name="timeline_marker" size={13} />
            타임라인
          </span>
          <span className="px-1.5 py-0.5 win98-inset text-[9.5px] font-mono leading-none">
            {data.scopeLabel} · L{cursorLine}/{data.rangeEndLine} · {data.flags.length}개
          </span>
        </div>

        {/* Dedicated hovered / active flag info slot (replaces bottom legend strip) */}
        <div className="flex-1 min-w-[80px] flex justify-center overflow-hidden">
          {displayInfo && (
            <div className="px-1.5 py-0.5 ui-tip text-[10px] truncate max-w-full leading-none">
              <b>L{displayInfo.line}</b> [{displayInfo.title}] {displayInfo.detail}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            className="win98-btn-compact !min-h-[20px] !px-1.5"
            onClick={jumpPrevFlag}
            aria-label="이전 플래그로 이동"
            title="이전 전환 플래그 (Shift+← / 휠 ↑)"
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
            onClick={jumpNextFlag}
            aria-label="다음 플래그로 이동"
            title="다음 전환 플래그 (Shift+→ / 휠 ↓)"
          >
            <SilkIcon name="resultset_next" size={11} />
          </button>

          <select
            aria-label="타임라인 범위"
            value={timelineScope}
            onChange={(e) => setTimelineScope(e.target.value as "label" | "file")}
            className="h-[20px] pl-1 pr-5 w-[84px] shrink-0 text-[10.5px] leading-none"
          >
            <option value="file">파일 전체</option>
            <option value="label">현재 라벨</option>
          </select>

          <select
            aria-label="타임라인 플래그 필터"
            value={timelineFilter}
            onChange={(e) => setTimelineFilter(e.target.value as "all" | "visual" | "dialogue")}
            className="h-[20px] pl-1 pr-5 w-[92px] shrink-0 text-[10.5px] leading-none"
          >
            <option value="all">전체 플래그</option>
            <option value="visual">시각 전환</option>
            <option value="dialogue">대사+전환</option>
          </select>
        </div>
      </div>

      {/* APG Slider track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        data-pane-focus
        aria-label="장면 타임라인 스크러버"
        aria-valuemin={data.rangeStartLine}
        aria-valuemax={data.rangeEndLine}
        aria-valuenow={cursorLine}
        aria-valuetext={`${data.scopeLabel}, ${cursorLine}번 줄${activeFlag ? `, ${activeFlag.title}` : ""}`}
        title="드래그·방향키: 줄 이동 · Shift+방향키·마우스 휠: 플래그 이동 · Space: 자동 재생 · 우클릭: 메뉴"
        onKeyDown={onTrackKeyDown}
        onWheel={(e) => {
          e.preventDefault();
          const forward = e.deltaY > 0 || e.deltaX > 0;
          if (e.shiftKey) {
            setCursorLine(
              forward
                ? Math.min(data.rangeEndLine, cursorLine + 1)
                : Math.max(data.rangeStartLine, cursorLine - 1),
            );
          } else {
            if (forward) jumpNextFlag();
            else jumpPrevFlag();
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          openTimelineMenu(e.clientX, e.clientY, e.currentTarget);
        }}
        className="relative h-[34px] win98-inset overflow-visible cursor-ew-resize mx-0.5 ui-focus-inset"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest("[data-flag-pin='1']")) return;
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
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
      >
        {/* Background scene color bands */}
        <div className="absolute inset-x-[2px] bottom-[2px] h-[9px] overflow-hidden flex pointer-events-none">
          {data.sceneBands.map((band, i) => (
            <div
              key={`${band.spec}-${i}`}
              style={{
                position: "absolute",
                left: `${band.startPct}%`,
                width: `${band.widthPct}%`,
                backgroundColor: band.color,
              }}
              className="h-full border-r border-white/60 flex items-center px-1 overflow-hidden"
              title={`${band.spec} (L${band.startLine}–L${band.endLine})`}
            >
              <span className="text-[8.5px] text-white font-bold truncate drop-shadow">{band.spec}</span>
            </div>
          ))}
        </div>

        {/* Lower rail: dialogue & audio ticks */}
        {lowerFlags.map((flag) => {
          const active = cursorLine >= flag.line && cursorLine <= flag.endLine;
          return (
            <button
              key={flag.id}
              data-flag-pin="1"
              type="button"
              tabIndex={-1}
              onClick={() => setCursorLine(flag.line)}
              onMouseEnter={() => setHovered(flag)}
              onMouseLeave={() => setHovered((cur) => (cur?.id === flag.id ? null : cur))}
              style={{ left: `${flag.pct}%`, backgroundColor: active ? "#ff3b30" : flag.color }}
              className="win98-plain-btn absolute bottom-[11px] -translate-x-1/2 w-[3px] h-[7px] opacity-80 hover:opacity-100 hover:w-[5px] z-10"
              title={`L${flag.line} · ${flag.title}: ${flag.detail}`}
            />
          );
        })}

        {/* Upper rail: visual transition flags */}
        {visualFlags.map((flag) => {
          const active = cursorLine >= flag.line && cursorLine <= flag.endLine;
          return (
            <button
              key={flag.id}
              data-flag-pin="1"
              type="button"
              tabIndex={-1}
              onClick={() => setCursorLine(flag.line)}
              onMouseEnter={() => setHovered(flag)}
              onMouseLeave={() => setHovered((cur) => (cur?.id === flag.id ? null : cur))}
              style={{ left: `${flag.pct}%` }}
              className={`win98-plain-btn absolute top-[1px] -translate-x-1/2 z-20 flex flex-col items-center transition-transform ${
                active ? "scale-110 z-30" : "hover:scale-110 hover:z-30"
              }`}
              title={`L${flag.line} · ${flag.title}: ${flag.detail}`}
            >
              <SilkIcon name={flag.icon} size={12} />
              <span className="w-[1px] h-[8px]" style={{ backgroundColor: active ? "#ff3b30" : flag.color }} />
            </button>
          );
        })}

        {/* Playhead needle */}
        <div
          style={{ left: `${playheadPct}%` }}
          className="absolute inset-y-[1px] -translate-x-1/2 w-[2px] bg-[#ff3b30] pointer-events-none z-40"
        >
          <div className="w-[8px] h-[5px] bg-[#ff3b30] border border-[#000000] -ml-[3px]" />
        </div>
      </div>
    </div>
  );
}
