import { useEffect, useMemo, useRef, useState } from "react";
import { buildTimelineData, type TimelineFlag } from "../lib/timeline";
import { useEditorStore } from "../store/editorStore";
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

  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [hovered, setHovered] = useState<TimelineFlag | null>(null);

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
    const prev = [...data.flags].reverse().find((f) => f.line < cursorLine);
    if (prev) setCursorLine(prev.line);
    else if (data.flags[0]) setCursorLine(data.flags[0].line);
  };

  const jumpNextFlag = () => {
    const next = data.flags.find((f) => f.line > cursorLine);
    if (next) setCursorLine(next.line);
  };

  const visualFlags = data.flags.filter((f) => f.isVisualTransition);
  const lowerFlags = data.flags.filter((f) => !f.isVisualTransition);

  return (
    <div className="shrink-0 win98-panel px-2 py-1.5 border-b border-[#808080] select-none flex flex-col gap-1">
      {/* Control strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 shrink-0">
          <SilkIcon name="timeline_marker" size={14} />
          <span className="font-bold text-[#000080]">타임라인</span>
          <span className="px-1.5 py-0.5 win98-inset text-[10px] font-mono leading-none">
            {data.scopeLabel} · L{cursorLine} / L{data.rangeEndLine}
          </span>
        </div>

        {/* Dedicated hover tooltip slot (never overlaps buttons) */}
        <div className="flex-1 min-w-[120px] flex justify-center overflow-hidden">
          {hovered && (
            <div className="px-1.5 py-0.5 bg-[#ffffe1] border border-[#000000] text-[#000000] text-[10px] truncate max-w-full leading-none">
              <b>L{hovered.line}</b> [{hovered.title}] {hovered.detail}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            className="win98-btn-compact"
            onClick={jumpPrevFlag}
            title="이전 전환 플래그로 이동"
          >
            <SilkIcon name="resultset_previous" size={12} />
            <span className="hidden sm:inline">이전</span>
          </button>
          <button
            type="button"
            className={`win98-btn-compact ${autoPlaying ? "is-active" : ""}`}
            onClick={() => setAutoPlaying(!autoPlaying)}
            title={autoPlaying ? "자동 미리보기 정지" : "전환 지점 순서대로 자동 미리보기"}
          >
            <SilkIcon name={autoPlaying ? "control_pause_blue" : "control_play_blue"} size={12} />
            <span className="hidden sm:inline">{autoPlaying ? "정지" : "미리보기"}</span>
          </button>
          <button
            type="button"
            className="win98-btn-compact"
            onClick={jumpNextFlag}
            title="다음 전환 플래그로 이동"
          >
            <span className="hidden sm:inline">다음</span>
            <SilkIcon name="resultset_next" size={12} />
          </button>

          <span className="w-px h-4 bg-[#808080] mx-1" />

          <select
            value={timelineScope}
            onChange={(e) => setTimelineScope(e.target.value as "label" | "file")}
            className="h-[22px] pl-1.5 pr-6 w-[92px] shrink-0 text-[11px] leading-none"
            title="타임라인 범위"
          >
            <option value="file">파일 전체</option>
            <option value="label">현재 라벨</option>
          </select>

          <select
            value={timelineFilter}
            onChange={(e) => setTimelineFilter(e.target.value as "all" | "visual" | "dialogue")}
            className="h-[22px] pl-1.5 pr-6 w-[104px] shrink-0 text-[11px] leading-none"
            title="표시할 플래그 필터"
          >
            <option value="all">전체 플래그</option>
            <option value="visual">시각 전환만</option>
            <option value="dialogue">대사+전환</option>
          </select>
        </div>
      </div>

      {/* Ruler & flag track */}
      <div
        ref={trackRef}
        className="relative h-[40px] win98-inset overflow-visible cursor-ew-resize mx-1"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("[data-flag-pin='1']")) return;
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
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
        {/* Background scene color bands along bottom */}
        <div className="absolute inset-x-[2px] bottom-[2px] h-[10px] overflow-hidden flex pointer-events-none">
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
              <span className="text-[9px] text-white font-bold truncate drop-shadow">{band.spec}</span>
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
              onClick={() => setCursorLine(flag.line)}
              onMouseEnter={() => setHovered(flag)}
              onMouseLeave={() => setHovered((cur) => (cur?.id === flag.id ? null : cur))}
              style={{ left: `${flag.pct}%`, backgroundColor: active ? "#000080" : flag.color }}
              className="win98-plain-btn absolute bottom-[12px] -translate-x-1/2 w-[3px] h-[8px] opacity-75 hover:opacity-100 hover:w-[5px] z-10"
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
              onClick={() => setCursorLine(flag.line)}
              onMouseEnter={() => setHovered(flag)}
              onMouseLeave={() => setHovered((cur) => (cur?.id === flag.id ? null : cur))}
              style={{ left: `${flag.pct}%` }}
              className={`win98-plain-btn absolute top-[1px] -translate-x-1/2 z-20 flex flex-col items-center transition-transform ${
                active ? "scale-110 z-30" : "hover:scale-110 hover:z-30"
              }`}
              title={`L${flag.line} · ${flag.title}: ${flag.detail}`}
            >
              <SilkIcon name={flag.icon} size={13} />
              <span
                className="w-[1px] h-[11px]"
                style={{ backgroundColor: active ? "#ff0000" : flag.color }}
              />
            </button>
          );
        })}

        {/* Playhead needle */}
        <div
          style={{ left: `${playheadPct}%` }}
          className="absolute inset-y-[1px] -translate-x-1/2 w-[2px] bg-[#ff0000] pointer-events-none z-40"
        >
          <div className="w-[8px] h-[5px] bg-[#ff0000] border border-[#000000] -ml-[3px]" />
        </div>
      </div>

      {/* Tiny legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#333333]">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-0.5"><SilkIcon name="flag_purple" size={11} /> 라벨</span>
          <span className="inline-flex items-center gap-0.5"><SilkIcon name="flag_green" size={11} /> 배경</span>
          <span className="inline-flex items-center gap-0.5"><SilkIcon name="flag_blue" size={11} /> 캐릭터</span>
          <span className="inline-flex items-center gap-0.5"><SilkIcon name="flag_yellow" size={11} /> 전환</span>
          <span className="inline-flex items-center gap-0.5"><SilkIcon name="flag_orange" size={11} /> 선택지</span>
          <span className="inline-flex items-center gap-0.5"><SilkIcon name="flag_red" size={11} /> 분기</span>
          <span className="inline-flex items-center gap-0.5"><SilkIcon name="flag_pink" size={11} /> 오디오</span>
        </div>
        <span>플래그 {data.flags.length}개 · 트랙 드래그로 즉시 이동</span>
      </div>
    </div>
  );
}
