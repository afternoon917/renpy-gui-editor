import type { ReactNode } from "react";
import { Hash, Music2, Sparkles } from "lucide-react";
import { assetUrl } from "../lib/api";
import { useEditorStore } from "../store/editorStore";

/** Safe lightweight renderer for common Ren'Py inline text tags: {b}, {i}, {color=#...} */
function renderRenpyText(text: string): ReactNode[] {
  const tokens = text.split(/(\{\/?(?:b|i|color(?:=[^}]+)?)\})/g);
  let bold = false;
  let italic = false;
  let color: string | null = null;
  const out: ReactNode[] = [];

  tokens.forEach((tok, idx) => {
    if (tok === "{b}") {
      bold = true;
    } else if (tok === "{/b}") {
      bold = false;
    } else if (tok === "{i}") {
      italic = true;
    } else if (tok === "{/i}") {
      italic = false;
    } else if (tok.startsWith("{color=") && tok.endsWith("}")) {
      color = tok.slice(7, -1);
    } else if (tok === "{/color}") {
      color = null;
    } else if (tok) {
      out.push(
        <span
          key={idx}
          className={`${bold ? "font-bold" : ""} ${italic ? "italic" : ""}`}
          style={color ? { color } : undefined}
        >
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
  const { sceneState, projectIndex, cursorLine, setCursorLine } = useEditorStore();
  const bgUrl = assetUrl(sceneState?.background_path, projectIndex?.game_path);

  return (
    <div className="shrink-0 bg-[#090c12] border-b border-studio-border p-2.5 flex items-center justify-center">
      <div className="relative w-full max-w-[780px] aspect-video rounded-xl overflow-hidden border border-studio-border shadow-2xl bg-gradient-to-br from-slate-900 via-indigo-950/60 to-slate-900 select-none">
        {/* Background Layer */}
        {bgUrl ? (
          <img
            src={bgUrl}
            alt={sceneState?.background_spec ?? "background"}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-studio-muted/60">
            {sceneState?.background_spec
              ? `배경 '${sceneState.background_spec}' 이미지 미연결`
              : "배경 없음 (scene 명령을 추가하세요)"}
          </div>
        )}

        {/* Top HUD badges */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-1.5">
            {sceneState?.active_label && (
              <span className="px-2 py-0.5 rounded-full bg-slate-950/75 backdrop-blur text-[10px] font-mono text-purple-200 border border-purple-400/30 flex items-center gap-1">
                <Hash className="w-2.5 h-2.5" />
                {sceneState.active_label} · L{cursorLine}
              </span>
            )}
            {sceneState?.transition && (
              <span className="px-2 py-0.5 rounded-full bg-indigo-950/75 backdrop-blur text-[10px] text-indigo-200 border border-indigo-400/30 flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5" />
                with {sceneState.transition}
              </span>
            )}
          </div>
          {sceneState?.bgm_file && (
            <span className="px-2 py-0.5 rounded-full bg-slate-950/75 backdrop-blur text-[10px] text-pink-200 border border-pink-400/30 flex items-center gap-1 max-w-[45%] truncate">
              <Music2 className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{sceneState.bgm_file.split("/").pop()}</span>
            </span>
          )}
        </div>

        {/* Character Sprites Layer */}
        {(sceneState?.characters ?? []).map((ch) => {
          const spriteUrl = assetUrl(ch.image_path, projectIndex?.game_path);
          return (
            <div
              key={ch.tag}
              className={`absolute bottom-0 h-[84%] flex items-end transition-all duration-200 pointer-events-none ${posClass(ch.position)} ${
                sceneState?.speaker_var && !ch.speaking ? "brightness-75 scale-[0.98]" : "brightness-105 z-10"
              }`}
            >
              {spriteUrl ? (
                <img
                  src={spriteUrl}
                  alt={ch.spec}
                  className="h-full w-auto max-w-[260px] object-contain drop-shadow-[0_12px_20px_rgba(0,0,0,0.55)]"
                />
              ) : (
                <div className="mb-24 px-3 py-2 rounded-lg bg-slate-950/80 border border-sky-400/40 text-xs text-sky-200">
                  {ch.spec}
                </div>
              )}
            </div>
          );
        })}

        {/* Active Menu Overlay */}
        {sceneState && sceneState.active_menu_choices.length > 0 && (
          <div className="absolute inset-x-0 top-[22%] flex flex-col items-center gap-2 px-8 z-20">
            {sceneState.active_menu_choices.map((choice) => (
              <button
                key={`${choice.start_line}:${choice.text}`}
                onClick={() => setCursorLine(choice.start_line)}
                className="w-full max-w-[440px] py-2 px-4 rounded-lg bg-slate-950/85 hover:bg-indigo-600/90 border border-indigo-300/45 text-slate-100 text-xs sm:text-sm font-medium shadow-lg backdrop-blur transition flex items-center justify-between gap-2"
              >
                <span className="truncate">{choice.text}</span>
                {choice.jump_target && (
                  <span className="text-[10px] text-amber-300 font-mono shrink-0">→ {choice.jump_target}</span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Dialogue Window */}
        {sceneState?.dialogue_text && (
          <div className="absolute inset-x-3 bottom-3 z-20">
            {sceneState.speaker_name && (
              <div
                className="inline-block mb-0.5 ml-2 px-3 py-0.5 rounded-t-lg bg-slate-950/88 border border-b-0 border-white/20 text-xs font-bold tracking-wide"
                style={{ color: sceneState.speaker_color ?? "#e2e8f0" }}
              >
                {sceneState.speaker_name}
              </div>
            )}
            <div className="rounded-xl bg-slate-950/85 backdrop-blur-md border border-white/15 px-4 py-3 min-h-[58px] shadow-xl">
              <p className="text-[13px] leading-relaxed text-slate-100">
                {renderRenpyText(sceneState.dialogue_text)}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
