import { useEffect, useMemo, useRef, useState } from "react";
import { isImeComposing, useFocusTrap } from "../lib/a11y";
import { assetUrl } from "../lib/api";
import { useModalHandoff } from "../lib/useModalHandoff";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";
import { SectionCard } from "./ui/SectionCard";

export function ImageLightboxModal() {
  const {
    lightboxImage,
    openImageLightbox,
    closeImageLightbox,
    projectIndex,
    allScriptContents,
    cursorLine,
    blocks,
    applyEdit,
    openFile,
    setStatus,
  } = useEditorStore();

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [checker, setChecker] = useState(true);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setZoom("fit");
    setNaturalSize(null);
  }, [lightboxImage?.rel_path]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !lightboxImage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY < 0) setZoom((z) => (z === "fit" ? 125 : Math.min(300, z + 25)));
      else setZoom((z) => (z === "fit" ? 75 : Math.max(25, z - 25)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [lightboxImage?.rel_path]);

  const handoff = useModalHandoff(Boolean(lightboxImage));

  useFocusTrap(dialogRef, Boolean(lightboxImage), {
    initialFocusRef: closeBtnRef,
    restoreFocus: true,
    onEscape: closeImageLightbox,
  });

  const gallery = useMemo(() => {
    if (!lightboxImage || !projectIndex) return [];
    return projectIndex.images.filter((i) => i.is_gui === lightboxImage.is_gui);
  }, [lightboxImage, projectIndex]);

  const galleryIdx = lightboxImage ? gallery.findIndex((i) => i.rel_path === lightboxImage.rel_path) : -1;

  const goPrev = () => {
    if (gallery.length <= 1 || galleryIdx < 0) return;
    openImageLightbox(gallery[(galleryIdx - 1 + gallery.length) % gallery.length]);
  };

  const goNext = () => {
    if (gallery.length <= 1 || galleryIdx < 0) return;
    openImageLightbox(gallery[(galleryIdx + 1) % gallery.length]);
  };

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

  const onDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      goPrev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      goNext();
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setZoom((z) => (z === "fit" ? 125 : Math.min(300, z + 25)));
    } else if (e.key === "-") {
      e.preventDefault();
      setZoom((z) => (z === "fit" ? 75 : Math.max(25, z - 25)));
    } else if (e.key === "0") {
      e.preventDefault();
      setZoom("fit");
    } else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      setChecker((c) => !c);
    }
  };

  return (
    <div
      data-handoff={handoff ? "1" : undefined}
      className="studio-modal-backdrop z-[85] bg-black/45 flex items-center justify-center p-4"
      onClick={closeImageLightbox}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lightbox-modal-title"
        onKeyDown={onDialogKeyDown}
        className="window w-full max-w-[920px] max-h-[calc(88dvh/var(--ui-css-zoom,1))] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="title-bar shrink-0">
          <div id="lightbox-modal-title" className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name="picture" size={14} />
            <span>
              이미지 미리보기 — {lightboxImage.spec}
              {gallery.length > 0 && galleryIdx >= 0 ? ` (${galleryIdx + 1}/${gallery.length})` : ""}
            </span>
          </div>
          <div className="title-bar-controls">
            <button ref={closeBtnRef} type="button" aria-label="Close" onClick={closeImageLightbox} />
          </div>
        </div>

        <div className="window-body flex-1 flex flex-col min-h-0 overflow-auto gap-2 p-2">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[var(--ui-border)]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="win98-btn-compact !px-1.5"
                disabled={gallery.length <= 1}
                onClick={goPrev}
                aria-label="이전 이미지"
                title="이전 이미지 (←)"
              >
                <SilkIcon name="arrow_left" size={12} />
              </button>
              <button
                type="button"
                className="win98-btn-compact !px-1.5"
                disabled={gallery.length <= 1}
                onClick={goNext}
                aria-label="다음 이미지"
                title="다음 이미지 (→)"
              >
                <SilkIcon name="arrow_right" size={12} />
              </button>
              <span className="w-px h-4 bg-[var(--ui-border-strong)] mx-0.5 opacity-50" />
              <button
                type="button"
                className={`win98-btn-compact ${zoom === "fit" ? "is-active" : ""}`}
                onClick={() => setZoom("fit")}
                title="화면 맞춤 (0)"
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
                className="win98-btn-compact !px-1.5"
                onClick={() => setZoom((z) => (z === "fit" ? 125 : Math.min(300, z + 25)))}
                aria-label="확대"
                title="확대 (+ / 휠 ↑)"
              >
                <SilkIcon name="zoom_in" size={12} />
              </button>
              <button
                type="button"
                className="win98-btn-compact !px-1.5"
                onClick={() => setZoom((z) => (z === "fit" ? 75 : Math.max(25, z - 25)))}
                aria-label="축소"
                title="축소 (- / 휠 ↓)"
              >
                <SilkIcon name="zoom_out" size={12} />
              </button>
              <button
                type="button"
                aria-pressed={checker}
                className={`win98-btn-compact ${checker ? "is-active" : ""}`}
                onClick={() => setChecker((c) => !c)}
                title="투명 배경 격자 표시/숨기기 (Space)"
              >
                격자
              </button>
            </div>

            <div className="flex items-center flex-wrap gap-1" role="group" aria-label="태그 복사 및 코드 삽입">
              <button type="button" className="win98-btn-compact" onClick={() => void copyTag()}>
                <SilkIcon name="page_copy" size={12} /> 태그 복사
              </button>
              <span className="ml-2 ui-muted">L{cursorLine} 아래 삽입</span>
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
                <SilkIcon name="image" size={12} /> scene
              </button>
              {(["left", "center", "right"] as const).map((pos) => (
                <button
                  key={pos}
                  title={`show · 캐릭터 배치 ${pos}`}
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
                  {pos === "left" ? "좌" : pos === "center" ? "중" : "우"}
                </button>
              ))}
            </div>
          </div>

          {/* Main preview + side metadata/usages */}
          <div className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-2">
            <div
              ref={viewportRef}
              onDoubleClick={() => setZoom((z) => (z === "fit" ? 100 : "fit"))}
              title="휠: 확대/축소 · 더블클릭: 맞춤/100% · ←/→: 이전/다음 이미지"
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

            <div className="md:col-span-4 flex flex-col gap-2.5 min-h-[220px]">
              <SectionCard title="이미지 정보" icon="information" bodyClassName="text-[11px] space-y-1">
                <div><b>태그:</b> <code className="font-mono text-[var(--ui-accent)]">{lightboxImage.spec}</code></div>
                <div><b>파일:</b> <span className="font-mono break-all">{lightboxImage.rel_path}</span></div>
                <div><b>해상도:</b> {naturalSize ? `${naturalSize.w} × ${naturalSize.h} px` : "로딩 중…"}</div>
                <div><b>분류:</b> {lightboxImage.is_gui ? "GUI 리소스" : "게임 이미지"}</div>
              </SectionCard>

              <SectionCard
                title={`사용된 스크립트 위치 (${usages.length})`}
                icon="script_code"
                className="flex-1 min-h-0 flex flex-col"
                bodyClassName="flex-1 min-h-0 flex flex-col p-1.5"
              >
                <div className="win98-inset flex-1 overflow-y-auto p-1 space-y-1 text-[11px]">
                  {usages.length === 0 ? (
                    <div className="p-2 ui-muted">아직 스크립트에서 참조되지 않았습니다</div>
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
              </SectionCard>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
