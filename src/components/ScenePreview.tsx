import type { ReactNode } from "react";
import { assetUrl } from "../lib/api";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";

/** Safe lightweight renderer for common Ren'Py inline text tags: {b}, {i}, {color=#...} */
function renderRenpyText(text: string): ReactNode[] {
  const tokens = text.split(/(\{\/?(?:b|i|color(?:=[^}]+)?)\})/g);
  let bold = false;
  let italic = false;
  let color: string | null = null;
  const out: ReactNode[] = [];

  tokens.forEach((tok, idx) => {
    if (tok === "{b}") bold = true;
    else if (tok === "{/b}") bold = false;
    else if (tok === "{i}") italic = true;
    else if (tok === "{/i}") italic = false;
    else if (tok.startsWith("{color=") && tok.endsWith("}")) color = tok.slice(7, -1);
    else if (tok === "{/color}") color = null;
    else if (tok) {
      out.push(
        <span key={idx} className={`${bold ? "font-bold" : ""} ${italic ? "italic" : ""}`} style={color ? { color } : undefined}>
          {tok}
        </span>,
      );
    }
  });
  return out;
}

function posClass(pos: string): string {
  switch (pos) {
    case "left":
      return "left-[22%] -translate-x-1/2";
    case "right":
      return "left-[78%] -translate-x-1/2";
    case "truecenter":
      return "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2";
    default:
      return "left-1/2 -translate-x-1/2";
  }
}

export function ScenePreview() {
  const { sceneState, projectIndex, cursorLine, setCursorLine, openImageLightbox } = useEditorStore();
  const bgUrl = assetUrl(sceneState?.background_path, projectIndex?.game_path);

  const openSpriteInLightbox = (relPath: string | null) => {
    if (!relPath || !projectIndex) return;
    const found = projectIndex.images.find((i) => i.rel_path === relPath);
    if (found) openImageLightbox(found);
  };

  return (
    <div className="shrink-0 win98-panel px-2 py-1.5 border-b border-[#808080] flex items-center justify-center">
      <div className="win98-inset p-[2px] w-full max-w-[720px]">
        <div className="relative w-full aspect-video overflow-hidden bg-[#14141c] select-none">
          {/* Background Layer (clickable -> jump to scene line) */}
          {bgUrl ? (
            <img
              src={bgUrl}
              alt={sceneState?.background_spec ?? "background"}
              onClick={() => sceneState?.background_line && setCursorLine(sceneState.background_line)}
              title={
                sceneState?.background_line
                  ? `클릭: 배경 코드(${sceneState.background_spec}, L${sceneState.background_line})로 이동`
                  : undefined
              }
              className={`absolute inset-0 w-full h-full object-cover ${
                sceneState?.background_line ? "cursor-pointer" : ""
              }`}
            />
          ) : (
            <div
              onClick={() => sceneState?.background_line && setCursorLine(sceneState.background_line)}
              className="absolute inset-0 flex items-center justify-center text-xs text-slate-300/80 cursor-pointer"
            >
              {sceneState?.background_spec
                ? `${sceneState.background_spec} (단색 / 미연결 배경)`
                : "배경 없음 (scene 명령을 추가하세요)"}
            </div>
          )}

          {/* Top HUD badges */}
          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none z-30">
            <div className="flex items-center gap-1">
              {sceneState?.active_label && (
                <span className="px-1.5 py-0.5 bg-[#000080]/85 text-white border border-white/50 text-[10px] font-mono inline-flex items-center gap-1">
                  <SilkIcon name="flag_purple" size={11} />
                  {sceneState.active_label} · L{cursorLine}
                </span>
              )}
              {sceneState?.transition && (
                <span className="px-1.5 py-0.5 bg-[#ffffe1] text-black border border-black text-[10px] inline-flex items-center gap-1">
                  <SilkIcon name="wand" size={11} />
                  with {sceneState.transition}
                </span>
              )}
            </div>
            {sceneState?.bgm_file && (
              <button
                type="button"
                onClick={() => sceneState.bgm_line && setCursorLine(sceneState.bgm_line)}
                title={sceneState.bgm_line ? `클릭: BGM 코드(L${sceneState.bgm_line})로 이동` : undefined}
                className="win98-plain-btn pointer-events-auto px-1.5 py-0.5 bg-[#ffffe1] text-black border border-black text-[10px] inline-flex items-center gap-1 max-w-[45%] truncate hover:bg-white"
              >
                <SilkIcon name="music" size={11} />
                <span className="truncate">{sceneState.bgm_file.split("/").pop()}</span>
              </button>
            )}
          </div>

          {/* Character Sprites Layer (clickable -> jump to show line, zoom icon -> Lightbox) */}
          {(sceneState?.characters ?? []).map((ch) => {
            const spriteUrl = assetUrl(ch.image_path, projectIndex?.game_path);
            return (
              <div
                key={ch.tag}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.shiftKey) openSpriteInLightbox(ch.image_rel_path);
                  else if (ch.source_line) setCursorLine(ch.source_line);
                }}
                title={`클릭: ${ch.spec} 코드(L${ch.source_line})로 이동 · Shift+클릭: 확대 보기`}
                className={`group absolute bottom-0 h-[86%] flex items-end cursor-pointer transition-all duration-150 ${posClass(ch.position)} ${
                  sceneState?.speaker_var && !ch.speaking ? "brightness-75 scale-[0.98]" : "brightness-105 z-10"
                }`}
              >
                {spriteUrl ? (
                  <img
                    src={spriteUrl}
                    alt={ch.spec}
                    draggable={false}
                    className="h-full w-auto max-w-[260px] object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)] group-hover:outline group-hover:outline-2 group-hover:outline-cyan-300"
                  />
                ) : (
                  <div className="mb-24 px-3 py-1.5 bg-[#ffffe1] border border-black text-[11px] text-black">
                    {ch.spec}
                  </div>
                )}
                {spriteUrl && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openSpriteInLightbox(ch.image_rel_path);
                    }}
                    title="스프라이트 크게 보기"
                    className="win98-plain-btn absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 bg-[#c0c0c0] border border-black shadow"
                  >
                    <SilkIcon name="magnifier_zoom_in" size={12} />
                  </button>
                )}
              </div>
            );
          })}

          {/* Active Menu Overlay */}
          {sceneState && sceneState.active_menu_choices.length > 0 && (
            <div className="absolute inset-x-0 top-[20%] flex flex-col items-center gap-1.5 px-8 z-20">
              {sceneState.active_menu_choices.map((choice) => (
                <button
                  key={`${choice.start_line}:${choice.text}`}
                  type="button"
                  onClick={() => setCursorLine(choice.start_line)}
                  className="win98-btn-compact w-full max-w-[440px] !py-1.5 !px-3 justify-between text-xs shadow-md"
                >
                  <span className="truncate font-bold">{choice.text}</span>
                  {choice.jump_target && (
                    <span className="text-[10px] text-[#000080] font-mono shrink-0">→ {choice.jump_target}</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Dialogue Window */}
          {sceneState?.dialogue_text && (
            <div
              onClick={() => setCursorLine(sceneState.cursor_line)}
              className="absolute inset-x-3 bottom-2.5 z-20 cursor-pointer"
              title="현재 대사 블록 선택"
            >
              {sceneState.speaker_name && (
                <div
                  className="inline-block mb-0 ml-2 px-2.5 py-0.5 bg-[#0e1726]/90 border border-b-0 border-white/50 text-xs font-bold"
                  style={{ color: sceneState.speaker_color ?? "#ffffff" }}
                >
                  {sceneState.speaker_name}
                </div>
              )}
              <div className="bg-[#0e1726]/90 border border-white/45 px-3.5 py-2.5 min-h-[50px] shadow-lg">
                <p className="text-[12.5px] leading-relaxed text-white">
                  {renderRenpyText(sceneState.dialogue_text)}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
