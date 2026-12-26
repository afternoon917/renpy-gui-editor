import { useEffect, useMemo, useState } from "react";
import { assetUrl } from "../lib/api";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";

export function ImageLightboxModal() {
  const {
    lightboxImage,
    closeImageLightbox,
    projectIndex,
    allScriptContents,
    cursorLine,
    blocks,
    applyEdit,
    openFile,
    setStatus,
  } = useEditorStore();

  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [checker, setChecker] = useState(true);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setZoom("fit");
    setNaturalSize(null);
  }, [lightboxImage?.rel_path]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeImageLightbox();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxImage, closeImageLightbox]);

  const usages = useMemo(() => {
    if (!lightboxImage) return [];
    const spec = lightboxImage.spec.toLowerCase();
    const out: { file: string; line: number; text: string }[] = [];
    for (const [file, text] of Object.entries(allScriptContents)) {
      if (file.startsWith("tl/")) continue;
      const lines = text.split("\n");
      lines.forEach((raw, idx) => {
        if (raw.toLowerCase().includes(spec)) {
          out.push({ file, line: idx + 1, text: raw.trim() });
        }
      });
    }
    return out;
  }, [lightboxImage, allScriptContents]);

  if (!lightboxImage) return null;

  const url = assetUrl(lightboxImage.abs_path, projectIndex?.game_path);
  const activeIndent = blocks.find((b) => cursorLine >= b.start_line && cursorLine <= b.end_line)?.indent ?? 4;

  const copyTag = async () => {
    try {
      await navigator.clipboard.writeText(lightboxImage.spec);
      setStatus(`이미지 태그 복사됨: ${lightboxImage.spec}`);
    } catch {
      setStatus(`이미지 태그: ${lightboxImage.spec}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      onClick={closeImageLightbox}
    >
      <div
        className="window w-full max-w-[920px] max-h-[88vh] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="title-bar">
          <div className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name="picture" size={14} />
            <span>이미지 미리보기 — {lightboxImage.spec}</span>
          </div>
          <div className="title-bar-controls">
            <button aria-label="Close" onClick={closeImageLightbox} />
          </div>
        </div>

        <div className="window-body flex-1 flex flex-col min-h-0 gap-2 p-2">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[var(--ui-border)]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={`win98-btn-compact ${zoom === "fit" ? "is-active" : ""}`}
                onClick={() => setZoom("fit")}
              >
                <SilkIcon name="zoom" size={12} /> 맞춤
              </button>
              {([50, 100, 150] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className={`win98-btn-compact ${zoom === pct ? "is-active" : ""}`}
                  onClick={() => setZoom(pct)}
                >
                  {pct}%
                </button>
              ))}
              <button
                type="button"
                className="win98-btn-compact"
                onClick={() => setZoom((z) => (z === "fit" ? 125 : Math.min(300, z + 25)))}
                title="확대"
              >
                <SilkIcon name="zoom_in" size={12} />
              </button>
              <button
                type="button"
                className="win98-btn-compact"
                onClick={() => setZoom((z) => (z === "fit" ? 75 : Math.max(25, z - 25)))}
                title="축소"
              >
                <SilkIcon name="zoom_out" size={12} />
              </button>
              <button
                type="button"
                className={`win98-btn-compact ${checker ? "is-active" : ""}`}
                onClick={() => setChecker((c) => !c)}
                title="투명 배경 격자 토글"
              >
                투명 격자
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button type="button" className="win98-btn-compact" onClick={() => void copyTag()}>
                <SilkIcon name="page_copy" size={12} /> 태그 복사
              </button>
              <button
                type="button"
                className="win98-btn-compact"
                onClick={() => {
                  void applyEdit(
                    {
                      op: "insert_kind_after",
                      after_line: cursorLine,
                      indent: activeIndent,
                      kind: { type: "scene", image_spec: lightboxImage.spec, transition: "fade" },
                    },
                    cursorLine + 1,
                  );
                  closeImageLightbox();
                }}
              >
                <SilkIcon name="image" size={12} /> scene 삽입
              </button>
              {(["left", "center", "right"] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => {
                    void applyEdit(
                      {
                        op: "insert_kind_after",
                        after_line: cursorLine,
                        indent: activeIndent,
                        kind: { type: "show", image_spec: lightboxImage.spec, position: pos, transition: "dissolve" },
                      },
                      cursorLine + 1,
                    );
                    closeImageLightbox();
                  }}
                >
                  show {pos === "left" ? "좌" : pos === "center" ? "중" : "우"}
                </button>
              ))}
            </div>
          </div>

          {/* Main preview + side metadata/usages */}
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 gap-2">
            <div
              className={`md:col-span-8 win98-inset min-h-[320px] max-h-[60vh] overflow-auto flex items-center justify-center p-2 ${
                checker ? "checkerboard-bg" : "bg-[#141720]"
              }`}
            >
              {url ? (
                <img
                  src={url}
                  alt={lightboxImage.spec}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                  }}
                  style={
                    zoom === "fit"
                      ? { maxWidth: "100%", maxHeight: "56vh", objectFit: "contain" }
                      : naturalSize
                        ? { width: `${Math.round(naturalSize.w * (zoom / 100))}px`, height: "auto", maxWidth: "none" }
                        : { width: `${zoom}%`, maxWidth: "none" }
                  }
                  className="select-none"
                />
              ) : (
                <span className="text-xs ui-muted">미리보기를 불러올 수 없습니다.</span>
              )}
            </div>

            <div className="md:col-span-4 flex flex-col gap-2 min-h-0">
              <fieldset className="p-2 text-[11px] space-y-1">
                <legend>이미지 정보</legend>
                <div><b>태그:</b> <code className="font-mono text-[var(--ui-accent)]">{lightboxImage.spec}</code></div>
                <div><b>파일:</b> <span className="font-mono break-all">{lightboxImage.rel_path}</span></div>
                <div><b>해상도:</b> {naturalSize ? `${naturalSize.w} × ${naturalSize.h} px` : "로딩 중..."}</div>
                <div><b>분류:</b> {lightboxImage.is_gui ? "GUI 리소스" : "게임 이미지"}</div>
              </fieldset>

              <fieldset className="p-2 flex-1 min-h-0 flex flex-col gap-1">
                <legend>사용된 스크립트 위치 ({usages.length})</legend>
                <div className="win98-inset flex-1 overflow-y-auto p-1 space-y-1 text-[11px]">
                  {usages.length === 0 ? (
                    <div className="p-2 ui-muted">아직 스크립트에서 참조되지 않았습니다.</div>
                  ) : (
                    usages.map((u, i) => (
                      <button
                        key={`${u.file}-${u.line}-${i}`}
                        type="button"
                        onClick={() => {
                          void openFile(u.file, u.line);
                          closeImageLightbox();
                        }}
                        className="win98-plain-btn w-full text-left px-1.5 py-1 text-[var(--ui-text)] hover:bg-[var(--ui-selection-bg)] hover:text-[var(--ui-selection-text)] flex flex-col gap-0.5 rounded-sm"
                      >
                        <span className="font-bold font-mono text-[10px]">
                          {u.file} : L{u.line}
                        </span>
                        <span className="font-mono text-[10px] truncate">{u.text}</span>
                      </button>
                    ))
                  )}
                </div>
              </fieldset>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
