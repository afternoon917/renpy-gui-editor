import { useRef, useState } from "react";
import { isImeComposing } from "../../lib/a11y";
import { getCssZoomFactor } from "../../lib/uiScale";

interface SplitHandleProps {
  orientation: "vertical" | "horizontal";
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  step?: number;
  invert?: boolean;
  /** When dragging pixel coordinates should scale into a percentage/custom range */
  scalePxToValue?: number;
  ariaLabel: string;
  controlsId: string;
  onChange: (next: number) => void;
  onToggleCollapse?: () => void;
  onReset?: () => void;
}

export function SplitHandle({
  orientation,
  value,
  min,
  max,
  defaultValue,
  step = 16,
  invert = false,
  scalePxToValue,
  ariaLabel,
  controlsId,
  onChange,
  onToggleCollapse,
  onReset,
}: SplitHandleProps) {
  const dragStartRef = useRef<{ pos: number; value: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v)));

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      pos: orientation === "vertical" ? e.clientX : e.clientY,
      value,
    };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const z = getCssZoomFactor();
    const rawDelta = ((orientation === "vertical" ? e.clientX : e.clientY) - start.pos) / z;
    const signedDelta = invert ? -rawDelta : rawDelta;
    const scaled = scalePxToValue ? signedDelta / scalePxToValue : signedDelta;
    onChange(clamp(start.value + scaled));
  };

  const endDrag = () => {
    dragStartRef.current = null;
    setDragging(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    const delta = e.shiftKey ? step * 3 : step;
    const sign = invert ? -1 : 1;

    if (orientation === "vertical") {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onChange(clamp(value - delta * sign));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onChange(clamp(value + delta * sign));
      }
    } else {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        onChange(clamp(value - delta * sign));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        onChange(clamp(value + delta * sign));
      }
    }

    if (e.key === "Home") {
      e.preventDefault();
      onChange(min);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(max);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (onToggleCollapse) onToggleCollapse();
      else onChange(defaultValue);
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={ariaLabel}
      aria-controls={controlsId}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      title={`${ariaLabel} (드래그: 크기 조절 · 더블클릭: 기본값 · 방향키 지원)`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => {
        if (onReset) onReset();
        else onChange(defaultValue);
      }}
      onKeyDown={onKeyDown}
      className={`ui-splitter shrink-0 ${
        orientation === "vertical" ? "ui-splitter-vertical" : "ui-splitter-horizontal"
      } ${dragging ? "is-dragging" : ""}`}
    />
  );
}
