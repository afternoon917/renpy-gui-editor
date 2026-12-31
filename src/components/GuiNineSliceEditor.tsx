import { useRef, useState } from "react";
import { SilkIcon } from "./SilkIcon";

interface GuiNineSliceEditorProps {
  label: string;
  relPath: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  borders: [number, number, number, number];
  onChange: (next: [number, number, number, number], continuing?: boolean) => void;
  onResetAuto: () => void;
}

type DragEdge = "left" | "top" | "right" | "bottom";

export function GuiNineSliceEditor({
  label,
  relPath,
  imageUrl,
  imageWidth,
  imageHeight,
  borders,
  onChange,
  onResetAuto,
}: GuiNineSliceEditorProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hasMovedRef = useRef(false);
  const [dragging, setDragging] = useState<DragEdge | null>(null);
  const [bLeft, bTop, bRight, bBottom] = borders;

  const safeW = Math.max(16, imageWidth);
  const safeH = Math.max(16, imageHeight);

  const clampBorders = (next: [number, number, number, number]): [number, number, number, number] => {
    const maxH = Math.max(4, Math.floor(safeW / 2) - 2);
    const maxV = Math.max(4, Math.floor(safeH / 2) - 2);
    return [
      Math.max(0, Math.min(maxH, Math.round(next[0]))),
      Math.max(0, Math.min(maxV, Math.round(next[1]))),
      Math.max(0, Math.min(maxH, Math.round(next[2]))),
      Math.max(0, Math.min(maxV, Math.round(next[3]))),
    ];
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const next: [number, number, number, number] = [...borders];
    if (dragging === "left") next[0] = rx * safeW;
    else if (dragging === "right") next[2] = (1 - rx) * safeW;
    else if (dragging === "top") next[1] = ry * safeH;
    else if (dragging === "bottom") next[3] = (1 - ry) * safeH;
    const continuing = hasMovedRef.current;
    hasMovedRef.current = true;
    onChange(clampBorders(next), continuing);
  };

  const startDrag = (edge: DragEdge) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    hasMovedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(edge);
  };

  const stopDrag = () => {
    hasMovedRef.current = false;
    setDragging(null);
  };

  const leftPct = (bLeft / safeW) * 100;
  const rightPct = (bRight / safeW) * 100;
  const topPct = (bTop / safeH) * 100;
  const bottomPct = (bBottom / safeH) * 100;

  return (
    <div className="win98-inset p-2.5 space-y-2 bg-[var(--ui-surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px]">
          <strong className="text-[var(--ui-accent)]">{label}</strong>{" "}
          <span className="font-mono ui-muted">
            {relPath} ({safeW}×{safeH}px)
          </span>
        </div>
        <button
          type="button"
          className="win98-btn-compact !min-h-[22px] !px-2 text-[10.5px]"
          onClick={onResetAuto}
        >
          <SilkIcon name="arrow_refresh" size={11} />
          <span>자동 계산 복원</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 items-start">
        {/* Interactive slicer */}
        <div className="lg:col-span-3 space-y-1.5">
          <div className="text-[10px] ui-muted">
            분홍 점선을 드래그해 늘어나지 않을 가장자리 너비를 정하세요.
          </div>
          <div
            ref={stageRef}
            onPointerMove={handlePointerMove}
            onPointerUp={stopDrag}
            onPointerCancel={stopDrag}
            className="relative w-full overflow-hidden border border-[var(--ui-border-strong)] select-none touch-none"
            style={{
              aspectRatio: `${safeW} / ${Math.max(36, safeH)}`,
              maxHeight: "220px",
              backgroundImage:
                "linear-gradient(45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.22) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.22) 75%)",
              backgroundSize: "16px 16px",
              backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
            }}
          >
            <img src={imageUrl} alt={label} draggable={false} className="w-full h-full object-fill pointer-events-none" />

            {/* Left line */}
            <button
              type="button"
              aria-label="9-Slice 왼쪽 분할선"
              onPointerDown={startDrag("left")}
              onPointerUp={stopDrag}
              className="win98-plain-btn absolute inset-y-0 w-3 -ml-1.5 cursor-ew-resize bg-transparent group z-10 touch-none"
              style={{ left: `${leftPct}%`, backgroundImage: "none" }}
              title={`Left: ${bLeft}px`}
            >
              <span className="block mx-auto h-full w-0 border-l-2 border-dashed border-pink-500 group-hover:border-pink-300" />
            </button>
            {/* Right line */}
            <button
              type="button"
              aria-label="9-Slice 오른쪽 분할선"
              onPointerDown={startDrag("right")}
              onPointerUp={stopDrag}
              className="win98-plain-btn absolute inset-y-0 w-3 -mr-1.5 cursor-ew-resize bg-transparent group z-10 touch-none"
              style={{ right: `${rightPct}%`, backgroundImage: "none" }}
              title={`Right: ${bRight}px`}
            >
              <span className="block mx-auto h-full w-0 border-l-2 border-dashed border-pink-500 group-hover:border-pink-300" />
            </button>
            {/* Top line */}
            <button
              type="button"
              aria-label="9-Slice 위쪽 분할선"
              onPointerDown={startDrag("top")}
              onPointerUp={stopDrag}
              className="win98-plain-btn absolute inset-x-0 h-3 -mt-1.5 cursor-ns-resize bg-transparent group z-10 touch-none"
              style={{ top: `${topPct}%`, backgroundImage: "none" }}
              title={`Top: ${bTop}px`}
            >
              <span className="block my-auto w-full h-0 border-t-2 border-dashed border-cyan-400 group-hover:border-cyan-200" />
            </button>
            {/* Bottom line */}
            <button
              type="button"
              aria-label="9-Slice 아래쪽 분할선"
              onPointerDown={startDrag("bottom")}
              onPointerUp={stopDrag}
              className="win98-plain-btn absolute inset-x-0 h-3 -mb-1.5 cursor-ns-resize bg-transparent group z-10 touch-none"
              style={{ bottom: `${bottomPct}%`, backgroundImage: "none" }}
              title={`Bottom: ${bBottom}px`}
            >
              <span className="block my-auto w-full h-0 border-t-2 border-dashed border-cyan-400 group-hover:border-cyan-200" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-[10.5px]">
            {(
              [
                ["좌 (L)", 0, bLeft],
                ["상 (T)", 1, bTop],
                ["우 (R)", 2, bRight],
                ["하 (B)", 3, bBottom],
              ] as const
            ).map(([cap, idx, val]) => (
              <label key={cap} className="flex flex-col gap-0.5">
                <span className="ui-muted">{cap}</span>
                <input
                  type="number"
                  min={0}
                  max={idx % 2 === 0 ? Math.floor(safeW / 2) : Math.floor(safeH / 2)}
                  value={val}
                  onChange={(e) => {
                    const next: [number, number, number, number] = [...borders];
                    next[idx] = Number(e.target.value) || 0;
                    onChange(clampBorders(next));
                  }}
                  className="px-1.5 py-0.5 font-mono text-[11px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Live stretch preview */}
        <div className="lg:col-span-2 space-y-1.5">
          <div className="text-[10px] ui-muted">이미지를 늘렸을 때</div>
          <div className="p-3 bg-[#101622] rounded flex flex-col items-center justify-center gap-2 min-h-[150px] border border-[var(--ui-border)]">
            <div
              className="w-full h-[56px] flex items-center justify-center text-[11px] text-white/90 font-semibold"
              style={{
                borderStyle: "solid",
                borderWidth: `${Math.min(20, bTop)}px ${Math.min(24, bRight)}px ${Math.min(20, bBottom)}px ${Math.min(24, bLeft)}px`,
                borderImageSource: `url("${imageUrl}")`,
                borderImageSlice: `${bTop} ${bRight} ${bBottom} ${bLeft} fill`,
                borderImageRepeat: "stretch",
              }}
            >
              가로로 늘리기
            </div>
            <div
              className="w-[72%] h-[78px] flex items-center justify-center text-[10.5px] text-white/90 font-semibold"
              style={{
                borderStyle: "solid",
                borderWidth: `${Math.min(20, bTop)}px ${Math.min(24, bRight)}px ${Math.min(20, bBottom)}px ${Math.min(24, bLeft)}px`,
                borderImageSource: `url("${imageUrl}")`,
                borderImageSlice: `${bTop} ${bRight} ${bBottom} ${bLeft} fill`,
                borderImageRepeat: "stretch",
              }}
            >
              가로·세로로 늘리기
            </div>
          </div>
          <div className="font-mono text-[10px] ui-muted">
            Borders({bLeft}, {bTop}, {bRight}, {bBottom})
          </div>
        </div>
      </div>
    </div>
  );
}
