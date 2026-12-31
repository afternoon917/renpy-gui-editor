import {openDesign} from "../store/workbench";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isImeComposing, isTextInputElement } from "../lib/a11y";
import { assetUrl } from "../lib/api";
import { shownDialogueLine } from "../lib/scriptLines";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { computeSurfaceStyle, shadowCss } from "./GuiStagePreview";
import { SilkIcon } from "./SilkIcon";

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
  const {
    sceneState,
    projectIndex,
    blocks,
    selectedBlockIndex,
    cursorLine,
    autoPlaying,
    activeGuiDesign,
    guiPreviewSyncEnabled,
    setCursorLine,
    selectBlock,
    setAutoPlaying,
    openImageLightbox,
    toggleGuiPreviewSync,

  } = useEditorStore();
  const ensurePaneVisible = useLayoutStore((s) => s.ensurePaneVisible);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const requestFocus = useUiOverlayStore((s) => s.requestFocus);
  const focusRequest = useUiOverlayStore((s) => s.focusRequest);
  const clearFocusRequest = useUiOverlayStore((s) => s.clearFocusRequest);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dialogueTextRef = useRef<HTMLParagraphElement | null>(null);
  const [dialogueExpanded, setDialogueExpanded] = useState(false);
  const [dialogueTruncated, setDialogueTruncated] = useState(false);
  const bgUrl = assetUrl(sceneState?.background_path, projectIndex?.game_path);
  const guiSync = guiPreviewSyncEnabled && activeGuiDesign ? activeGuiDesign : null;

  useEffect(() => {
    setDialogueExpanded(false);
  }, [sceneState?.cursor_line, sceneState?.dialogue_text]);

  useLayoutEffect(() => {
    const el = dialogueTextRef.current;
    if (!el || dialogueExpanded) return;
    const measure = () => {
      setDialogueTruncated(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sceneState?.dialogue_text, dialogueExpanded, guiSync]);

  useEffect(() => {
    if (focusRequest?.target === "preview") {
      stageRef.current?.focus();
      clearFocusRequest();
    }
  }, [focusRequest, clearFocusRequest]);

  const openSpriteInLightbox = (relPath: string | null) => {
    if (!relPath || !projectIndex) return;
    const found = projectIndex.images.find((i) => i.rel_path === relPath);
    if (found) openImageLightbox(found);
  };

  // The box keeps showing the last line of dialogue while the cursor sits on show/play/hide.
  const dialogueLine = sceneState ? (shownDialogueLine(blocks, sceneState.cursor_line) ?? sceneState.cursor_line) : 1;

  const editCurrentLineInInspector = (line: number) => {
    setAutoPlaying(false);
    setCursorLine(line);
    ensurePaneVisible("inspector");
    window.setTimeout(() => requestFocus("inspector"), 20);
  };

  const onStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e) || isTextInputElement(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      const idx = selectedBlockIndex ?? 0;
      if (blocks.length > 0) selectBlock(Math.max(0, idx - 1));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      const idx = selectedBlockIndex ?? 0;
      if (blocks.length > 0) selectBlock(Math.min(blocks.length - 1, idx + 1));
    } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (sceneState) editCurrentLineInInspector(sceneState.cursor_line);
    } else if (e.key.toLowerCase() === "z") {
      e.preventDefault();
      const speaking = sceneState?.characters.find((c) => c.speaking && c.image_rel_path);
      const anyChar = sceneState?.characters.find((c) => c.image_rel_path);
      openSpriteInLightbox(speaking?.image_rel_path ?? anyChar?.image_rel_path ?? sceneState?.background_rel_path ?? null);
    } else if (e.key.toLowerCase() === "b") {
      e.preventDefault();
      if (sceneState?.background_line) {
        setCursorLine(sceneState.background_line);
        requestFocus("code");
      }
    } else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      setAutoPlaying(!autoPlaying);
    }
  };

  const openStageContextMenu = (x: number, y: number) => {
    const idx = selectedBlockIndex ?? 0;
    openContextMenu({
      x,
      y,
      label: "장면 미리보기 메뉴",
      items: [
        {
          id: "pv-prev",
          label: "이전 장면 블록",
          shortcut: "←",
          icon: "resultset_previous",
          disabled: blocks.length === 0 || idx <= 0,
          onSelect: () => selectBlock(Math.max(0, idx - 1)),
        },
        {
          id: "pv-next",
          label: "다음 장면 블록",
          shortcut: "→",
          icon: "resultset_next",
          disabled: blocks.length === 0 || idx >= blocks.length - 1,
          onSelect: () => selectBlock(Math.min(blocks.length - 1, idx + 1)),
        },
        {
          id: "pv-play",
          label: autoPlaying ? "자동 미리보기 정지" : "자동 미리보기 재생",
          shortcut: "Space",
          icon: autoPlaying ? "control_pause_blue" : "control_play_blue",
          onSelect: () => setAutoPlaying(!autoPlaying),
        },
        { type: "separator" },
        ...(sceneState
          ? [
              {
                id: "pv-edit",
                label: "속성에서 편집",
                shortcut: "Enter",
                icon: "wrench" as const,
                onSelect: () => editCurrentLineInInspector(sceneState.cursor_line),
              },
            ]
          : []),
        ...(sceneState?.background_line
          ? [
              {
                id: "bg-jump",
                label: `배경 코드로 이동 (L${sceneState.background_line})`,
                shortcut: "B",
                icon: "bullet_go" as const,
                onSelect: () => {
                  setCursorLine(sceneState.background_line!);
                  requestFocus("code");
                },
              },
            ]
          : []),
        ...(sceneState?.background_rel_path || sceneState?.characters.some((c) => c.image_rel_path)
          ? [
              {
                id: "bg-lightbox",
                label: "이미지 크게 보기",
                shortcut: "Z",
                icon: "magnifier_zoom_in" as const,
                onSelect: () => {
                  const speaking = sceneState?.characters.find((c) => c.speaking && c.image_rel_path);
                  const anyChar = sceneState?.characters.find((c) => c.image_rel_path);
                  openSpriteInLightbox(
                    speaking?.image_rel_path ?? anyChar?.image_rel_path ?? sceneState?.background_rel_path ?? null,
                  );
                },
              },
            ]
          : []),
        { type: "separator" },
        {
          id: "pv-gui-sync",
          label: "커스텀 GUI 스타일 미리보기 적용",
          checked: guiPreviewSyncEnabled,
          onSelect: toggleGuiPreviewSync,
        },
        {
          id: "pv-open-gui",
          label: "에셋에서 GUI 시안 편집...",
          shortcut: "Ctrl+3",
          icon: "color_wheel",
          onSelect: () => void openDesign(),
        },
        { type: "separator" },
        {
          id: "pv-code",
          label: "코드 편집기로 이동",
          icon: "page_code",
          onSelect: () => requestFocus("code"),
        },
      ],
    });
  };

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        openStageContextMenu(e.clientX, e.clientY);
      }}
      className="preview-viewport w-full h-full min-h-0 bg-[var(--ui-surface)] p-1 flex items-center justify-center overflow-hidden"
    >
      <div
        ref={stageRef}
        onDoubleClick={() => useLayoutStore.getState().toggleMaximizePane("preview")}
        tabIndex={0}
        data-pane-focus
        role="region"
        aria-label="16:9 장면 미리보기 무대"
        onKeyDown={onStageKeyDown}
        title="←/→: 장면 넘기기 · Enter: 대사 편집 · Z: 이미지 확대 · B: 배경 코드 · Space: 재생 · 우클릭: 메뉴"
        className="win98-inset p-[2px] max-w-full max-h-full aspect-video h-full preview-stage flex items-stretch ui-focus-inset"
      >
        <div
          className="relative w-full h-full overflow-hidden bg-[#14141c] select-none"
        >
          {bgUrl ? (
            <img
              src={bgUrl}
              alt={sceneState?.background_spec ?? "background"}
              onClick={() => sceneState?.background_line && setCursorLine(sceneState.background_line)}
              onDoubleClick={(e) => {
                if (!sceneState?.background_line) return;
                e.stopPropagation();
                editCurrentLineInInspector(sceneState.background_line);
              }}
              className={`absolute inset-0 w-full h-full object-cover ${
                sceneState?.background_line ? "cursor-pointer" : ""
              }`}
            />
          ) : (
            <div
              onClick={() => sceneState?.background_line && setCursorLine(sceneState.background_line)}
              onDoubleClick={(e) => {
                if (!sceneState?.background_line) return;
                e.stopPropagation();
                editCurrentLineInInspector(sceneState.background_line);
              }}
              className="absolute inset-0 flex items-center justify-center text-xs text-slate-300/80 cursor-pointer"
            >
              {sceneState?.background_spec
                ? `${sceneState.background_spec} (단색 / 미연결 배경)`
                : "배경 없음 (scene 명령을 추가하세요)"}
            </div>
          )}

          {/* Top HUD badges */}
          <div className="preview-hud absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-2 pointer-events-none z-30">
            <div className="flex items-center gap-1 min-w-0">
              {sceneState?.active_label && (
                <span className="preview-hud-pill inline-flex items-center gap-1 font-mono truncate">
                  <SilkIcon name="flag_purple" size={10} />
                  <span className="truncate">{sceneState.active_label} · L{cursorLine}</span>
                </span>
              )}
              {sceneState?.transition && (
                <span className="preview-hud-pill inline-flex items-center gap-1 shrink-0">
                  <SilkIcon name="wand" size={10} />
                  with {sceneState.transition}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 pointer-events-auto min-w-0 shrink-0">
              {sceneState?.bgm_file && (
                <button
                  type="button"
                  onClick={() => sceneState.bgm_line && setCursorLine(sceneState.bgm_line)}
                  title={sceneState.bgm_line ? `클릭: BGM 코드(L${sceneState.bgm_line})로 이동` : undefined}
                  className="win98-plain-btn preview-hud-pill inline-flex items-center gap-1 max-w-[160px] truncate hover:opacity-90"
                >
                  <SilkIcon name="music" size={10} />
                  <span className="truncate">{sceneState.bgm_file.split("/").pop()}</span>
                </button>
              )}
              <button
                type="button"
                aria-label="장면 메뉴 열기"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  openStageContextMenu(r.left, r.bottom + 4);
                }}
                className="touch-only-action win98-btn-compact !min-h-[24px] !min-w-[24px] !px-1 text-[11px]"
              >
                ⋯
              </button>
            </div>
          </div>

          {/* Character Sprites */}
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
                onDoubleClick={(e) => {
                  if (!ch.source_line) return;
                  e.stopPropagation();
                  editCurrentLineInInspector(ch.source_line);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    label: `${ch.spec} 메뉴`,
                    items: [
                      {
                        id: "sp-jump",
                        label: `등장 코드로 이동 (L${ch.source_line})`,
                        icon: "bullet_go",
                        onSelect: () => {
                          setCursorLine(ch.source_line);
                          requestFocus("code");
                        },
                      },
                      {
                        id: "sp-edit",
                        label: "속성에서 위치·표정 편집",
                        icon: "wrench",
                        onSelect: () => editCurrentLineInInspector(ch.source_line),
                      },
                      ...(ch.image_rel_path
                        ? [
                            {
                              id: "sp-zoom",
                              label: "스프라이트 확대 보기",
                              shortcut: "Z",
                              icon: "magnifier_zoom_in" as const,
                              onSelect: () => openSpriteInLightbox(ch.image_rel_path),
                            },
                          ]
                        : []),
                    ],
                  });
                }}
                title={`클릭: ${ch.spec} (L${ch.source_line}) · Shift+클릭/Z: 확대`}
                className={`group absolute bottom-0 h-[86%] flex items-end cursor-pointer ${posClass(ch.position)} ${
                  sceneState?.speaker_var && !ch.speaking ? "brightness-75 scale-[0.98]" : "brightness-105 z-10"
                }`}
              >
                {spriteUrl ? (
                  <img
                    src={spriteUrl}
                    alt={ch.spec}
                    draggable={false}
                    className="h-full w-auto max-w-none shrink-0 object-contain object-bottom drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)] group-hover:outline group-hover:outline-2 group-hover:outline-cyan-300"
                  />
                ) : (
                  <div className="mb-16 px-2.5 py-1 ui-tip text-[10.5px]">{ch.spec}</div>
                )}
              </div>
            );
          })}

          {/* Menu Choices */}
          {sceneState && sceneState.active_menu_choices.length > 0 && (
            <div className="absolute inset-x-0 top-[18%] flex flex-col items-center gap-1 px-6 z-20">
              {sceneState.active_menu_choices.map((choice) => (
                <button
                  key={`${choice.start_line}:${choice.text}`}
                  type="button"
                  onClick={() => setCursorLine(choice.start_line)}
                  onDoubleClick={(e) => { e.stopPropagation(); editCurrentLineInInspector(choice.start_line); }}
                  className={
                    guiSync
                      ? "w-full max-w-[420px] px-3 py-1.5 flex items-center justify-between text-[11px] shadow-md cursor-pointer"
                      : "win98-btn-compact w-full max-w-[400px] !py-1 !px-2.5 justify-between text-[11px] shadow-md"
                  }
                  style={
                    guiSync
                      ? {
                          color: guiSync.choice.idle.textColor,
                          textShadow: shadowCss(guiSync.typography.textShadow),
                          ...computeSurfaceStyle(
                            guiSync,
                            "choice_idle",
                            guiSync.choice.idle.background,
                            guiSync.choice.idle.borderWidth,
                            guiSync.choice.idle.borderStyle,
                            guiSync.choice.idle.borderColor,
                            guiSync.choice.idle.borderRadius,
                            guiSync.choice.idle.shadow,
                            guiSync.choice.idle.pattern,
                            0.45,
                          ),
                        }
                      : undefined
                  }
                >
                  <span className="truncate font-bold">{choice.text}</span>
                  {choice.jump_target && (
                    <span className="text-[9.5px] font-mono shrink-0" style={{ color: guiSync ? guiSync.palette.accent : "var(--ui-accent)" }}>
                      → {choice.jump_target}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Dialogue Box */}
          {sceneState?.dialogue_text && (
            <div
              onClick={() => setCursorLine(dialogueLine)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                editCurrentLineInInspector(dialogueLine);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  label: "대사창 메뉴",
                  items: [
                    {
                      id: "dlg-edit",
                      label: "속성에서 대사 편집",
                      shortcut: "더블클릭",
                      icon: "wrench",
                      onSelect: () => editCurrentLineInInspector(dialogueLine),
                    },
                    {
                      id: "dlg-gui",
                      label: "에셋에서 GUI 시안 꾸미기...",
                      shortcut: "Ctrl+3",
                      icon: "color_wheel",
                      onSelect: () => void openDesign(),
                    },
                    {
                      id: "dlg-code",
                      label: `코드 줄로 포커스 (L${dialogueLine})`,
                      icon: "page_code",
                      onSelect: () => {
                        setCursorLine(dialogueLine);
                        requestFocus("code");
                      },
                    },
                  ],
                });
              }}
              className="absolute inset-x-2.5 bottom-2 z-20 cursor-pointer"
              title="클릭: 대사 선택 · 더블클릭: 속성 편집"
            >
              {sceneState.speaker_name && (
                <div
                  className={
                    guiSync
                      ? "inline-block mb-0.5 ml-2 px-2.5 py-0.5 text-[11px] font-bold leading-tight"
                      : "inline-block mb-0 ml-2 px-2 py-0.5 bg-[#0e1726]/90 border border-b-0 border-white/50 text-[11px] font-bold leading-tight"
                  }
                  style={
                    guiSync
                      ? {
                          color: sceneState.speaker_color ?? guiSync.namebox.color,
                          textShadow: shadowCss(guiSync.typography.textShadow),
                          ...computeSurfaceStyle(
                            guiSync,
                            "namebox",
                            guiSync.namebox.background,
                            guiSync.namebox.borderWidth,
                            guiSync.namebox.borderStyle,
                            guiSync.namebox.borderColor,
                            guiSync.namebox.borderRadius,
                            guiSync.namebox.shadow,
                            guiSync.namebox.pattern,
                            0.45,
                          ),
                        }
                      : { color: sceneState.speaker_color ?? "#ffffff" }
                  }
                >
                  {sceneState.speaker_name}
                </div>
              )}
              <div
                className={
                  guiSync
                    ? "px-3 py-1.5 min-h-[40px] shadow-lg"
                    : "bg-[#0e1726]/90 border border-white/45 px-3 py-1.5 min-h-[38px] shadow-lg"
                }
                style={
                  guiSync
                    ? computeSurfaceStyle(
                        guiSync,
                        "textbox",
                        guiSync.textbox.background,
                        guiSync.textbox.borderWidth,
                        guiSync.textbox.borderStyle,
                        guiSync.textbox.borderColor,
                        guiSync.textbox.borderRadius,
                        guiSync.textbox.shadow,
                        guiSync.textbox.pattern,
                        0.45,
                      )
                    : undefined
                }
              >
                <p
                  ref={dialogueTextRef}
                  title={sceneState.dialogue_text}
                  className={`text-[11.5px] leading-snug ${dialogueExpanded ? "max-h-[120px] overflow-y-auto" : "line-clamp-3"}`}
                  style={
                    guiSync
                      ? {
                          color: guiSync.palette.text,
                          textAlign: guiSync.textbox.textAlign,
                          lineHeight: guiSync.typography.lineHeight,
                          textShadow: shadowCss(guiSync.typography.textShadow),
                        }
                      : { color: "#ffffff" }
                  }
                >
                  {renderRenpyText(sceneState.dialogue_text)}
                </p>
                {(dialogueTruncated || dialogueExpanded) && (() => {
                  const plain = sceneState.dialogue_text.replace(/\{[^}]*\}/g, "");
                  const isLong = plain.length >= 140 || (plain.match(/\n/g)?.length ?? 0) >= 3;
                  return (
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      {dialogueTruncated && isLong ? (
                        <span className="text-[10px] text-amber-300 font-semibold inline-flex items-center gap-1 truncate">
                          <SilkIcon name="error" size={11} />
                          긴 대사 — 게임에서 잘릴 수 있음
                        </span>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDialogueExpanded((v) => !v);
                        }}
                        className="win98-plain-btn text-[10px] underline text-[#93c5fd] hover:text-white px-1 py-0.5 shrink-0"
                      >
                        {dialogueExpanded ? "접기" : "전문 보기"}
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
