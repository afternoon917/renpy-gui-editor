import { useMemo, useRef, useState } from "react";
import { assetUrl } from "../lib/api";
import type { ImageAsset } from "../lib/types";
import { useEditorStore, type SidebarTab } from "../store/editorStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";

export type DraggedAssetPayload =
  | { kind: "image"; spec: string; relPath: string; isBg: boolean }
  | { kind: "audio"; relPath: string; name: string }
  | { kind: "character"; varName: string; displayName: string };

export const RENPY_ASSET_MIME = "application/x-renpy-asset";

export function AssetSidebar() {
  const {
    projectIndex,
    allScriptContents,
    activeFile,
    cursorLine,
    blocks,
    sidebarTab,
    setSidebarTab,
    openFile,
    applyEdit,
    openImageLightbox,
  } = useEditorStore();

  const [query, setQuery] = useState("");
  const [imageFilter, setImageFilter] = useState<"game" | "gui" | "all">("game");
  const [showTlScripts, setShowTlScripts] = useState(false);
  const [playingAudio, setPlayingAudio] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [showAddChar, setShowAddChar] = useState(false);
  const [newVar, setNewVar] = useState("e");
  const [newName, setNewName] = useState("Eileen");
  const [newColor, setNewColor] = useState("#ffd89b");
  const [newImgTag, setNewImgTag] = useState("");

  const activeIndent = blocks.find((b) => cursorLine >= b.start_line && cursorLine <= b.end_line)?.indent ?? 4;

  const insertAtCursor = async (patch: Parameters<typeof applyEdit>[0]) => {
    await applyEdit(patch, cursorLine + 1);
  };

  const toggleAudioPreview = (relPath: string, absPath: string) => {
    const url = assetUrl(absPath, projectIndex?.game_path);
    if (!url) return;
    if (playingAudio === relPath) {
      audioRef.current?.pause();
      setPlayingAudio(null);
      return;
    }
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(url);
    audio.onended = () => setPlayingAudio(null);
    audio.play().catch(() => setPlayingAudio(null));
    audioRef.current = audio;
    setPlayingAudio(relPath);
  };

  const handleAddCharacter = async () => {
    if (!newVar.trim() || !newName.trim()) return;
    await applyEdit(
      {
        op: "insert_kind_after",
        after_line: 0,
        indent: 0,
        kind: {
          type: "define_character",
          var_name: newVar.trim(),
          display_name: newName.trim(),
          color: newColor.trim() || null,
          image_tag: newImgTag.trim() || null,
        },
      },
      1,
    );
    setShowAddChar(false);
    setNewVar("");
    setNewName("");
    setNewImgTag("");
  };

  const mainScripts = (projectIndex?.scripts ?? []).filter((s) => !s.rel_path.startsWith("tl/"));
  const tlScripts = (projectIndex?.scripts ?? []).filter((s) => s.rel_path.startsWith("tl/"));

  const filteredImages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (projectIndex?.images ?? []).filter((img) => {
      if (imageFilter === "game" && img.is_gui) return false;
      if (imageFilter === "gui" && !img.is_gui) return false;
      if (!q) return true;
      return img.spec.toLowerCase().includes(q) || img.rel_path.toLowerCase().includes(q);
    });
  }, [projectIndex?.images, imageFilter, query]);

  const gameImgCount = (projectIndex?.images ?? []).filter((i) => !i.is_gui).length;
  const guiImgCount = (projectIndex?.images ?? []).filter((i) => i.is_gui).length;

  const charCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [file, text] of Object.entries(allScriptContents)) {
      if (file.startsWith("tl/")) continue;
      for (const ch of projectIndex?.characters ?? []) {
        const re = new RegExp(`^\\s*${ch.var_name}\\s+["']`, "gm");
        const m = text.match(re);
        map[ch.var_name] = (map[ch.var_name] ?? 0) + (m?.length ?? 0);
      }
    }
    return map;
  }, [allScriptContents, projectIndex?.characters]);

  const setDragPayload = (e: React.DragEvent, payload: DraggedAssetPayload) => {
    e.dataTransfer.setData(RENPY_ASSET_MIME, JSON.stringify(payload));
    e.dataTransfer.effectAllowed = "copy";
  };

  const tabs: { id: SidebarTab; label: string; icon: SilkIconName }[] = [
    { id: "files", label: "스크립트", icon: "script" },
    { id: "images", label: "이미지", icon: "images" },
    { id: "audio", label: "오디오", icon: "music" },
    { id: "characters", label: "캐릭터", icon: "group" },
  ];

  const renderImageCard = (img: ImageAsset) => {
    const url = assetUrl(img.abs_path, projectIndex?.game_path);
    const isBg = img.tag === "bg";
    return (
      <div
        key={img.rel_path}
        draggable
        onDragStart={(e) => setDragPayload(e, { kind: "image", spec: img.spec, relPath: img.rel_path, isBg })}
        className="win98-raised p-1 space-y-1 cursor-grab active:cursor-grabbing"
        title="클릭: 크게 보기 · 코드 에디터로 드래그: 삽입 코드 추천"
      >
        <button
          type="button"
          onClick={() => openImageLightbox(img)}
          className={`win98-plain-btn relative w-full h-24 win98-inset overflow-hidden flex items-center justify-center group ${
            isBg ? "bg-[#222]" : "checkerboard-bg"
          }`}
          title="클릭하여 원본 크기로 자세히 보기"
        >
          {url ? (
            <img
              src={url}
              alt={img.spec}
              draggable={false}
              className={isBg ? "w-full h-full object-cover" : "h-full object-contain"}
            />
          ) : (
            <SilkIcon name="picture" size={16} />
          )}
          <span className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 px-1 py-0.5 ui-tip text-[9px] flex items-center gap-0.5 shadow-sm transition-opacity">
            <SilkIcon name="magnifier_zoom_in" size={11} />
            확대
          </span>
        </button>

        <div className="flex items-center justify-between gap-1 px-0.5">
          <span className="text-[11px] font-bold font-mono text-[var(--ui-accent)] truncate" title={img.spec}>
            {img.spec}
          </span>
          <button
            type="button"
            className="win98-plain-btn p-0.5 ui-row-hover rounded-sm"
            onClick={() => openImageLightbox(img)}
            title="이미지 상세 보기"
          >
            <SilkIcon name="magnifier" size={12} />
          </button>
        </div>

        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 text-[10px]"
            onClick={() =>
              void insertAtCursor({
                op: "insert_kind_after",
                after_line: cursorLine,
                indent: activeIndent,
                kind: { type: "scene", image_spec: img.spec, transition: "fade" },
              })
            }
          >
            scene
          </button>
          {(["left", "center", "right"] as const).map((pos) => (
            <button
              key={pos}
              type="button"
              className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 text-[10px]"
              onClick={() =>
                void insertAtCursor({
                  op: "insert_kind_after",
                  after_line: cursorLine,
                  indent: activeIndent,
                  kind: {
                    type: "show",
                    image_spec: img.spec,
                    position: pos,
                    transition: "dissolve",
                  },
                })
              }
            >
              {pos === "left" ? "좌" : pos === "center" ? "중" : "우"}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <aside className="w-[264px] shrink-0 win98-panel flex flex-col min-h-0 p-1 gap-1">
      {/* Tab Row */}
      <div className="grid grid-cols-4 gap-0.5 shrink-0">
        {tabs.map((t) => {
          const active = sidebarTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSidebarTab(t.id)}
              className={`win98-btn-compact flex-col !py-1 !px-0.5 !gap-0.5 text-[10px] ${
                active ? "is-active text-[var(--ui-accent)]" : ""
              }`}
            >
              <SilkIcon name={t.icon} size={14} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto win98-inset p-1.5 space-y-1.5">
        {sidebarTab === "files" && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold text-[var(--ui-accent)] px-1 flex items-center gap-1 border-b border-[var(--ui-border)] pb-1">
              <SilkIcon name="folder" size={13} />
              <span>game/ 스크립트 ({mainScripts.length})</span>
            </div>
            {mainScripts.map((script) => {
              const isOpen = script.rel_path === activeFile;
              return (
                <div key={script.rel_path} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => void openFile(script.rel_path)}
                    className={`win98-plain-btn w-full text-left px-1.5 py-1 text-[11px] flex items-center gap-1.5 rounded-sm ${
                      isOpen
                        ? "bg-[var(--ui-selection-bg)] text-[var(--ui-selection-text)] font-bold"
                        : "text-[var(--ui-text)] ui-row-hover"
                    }`}
                  >
                    <SilkIcon name="page_white_code" size={13} />
                    <span className="truncate">{script.rel_path}</span>
                  </button>
                  {script.labels.length > 0 && (
                    <div className="pl-4 space-y-0.5 border-l border-dotted border-[var(--ui-border-strong)] ml-2">
                      {script.labels.map((lbl) => (
                        <button
                          key={`${script.rel_path}:${lbl.name}:${lbl.line}`}
                          type="button"
                          onClick={() => void openFile(script.rel_path, lbl.line)}
                          className="win98-plain-btn w-full text-left px-1.5 py-0.5 text-[11px] text-[var(--ui-text-muted)] hover:bg-[var(--ui-selection-bg)] hover:text-[var(--ui-selection-text)] flex items-center justify-between gap-1 rounded-sm"
                        >
                          <span className="flex items-center gap-1 truncate">
                            <SilkIcon name="flag_purple" size={12} />
                            <span className="truncate">{lbl.name}</span>
                          </span>
                          <span className="text-[9px] font-mono opacity-75">L{lbl.line}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {tlScripts.length > 0 && (
              <div className="pt-1 border-t border-[var(--ui-border)]">
                <button
                  type="button"
                  onClick={() => setShowTlScripts((v) => !v)}
                  className="win98-plain-btn w-full text-left px-1.5 py-1 text-[11px] text-[var(--ui-text-muted)] ui-row-hover flex items-center gap-1.5 rounded-sm"
                >
                  <SilkIcon name="folder_go" size={13} />
                  <span>번역 파일 tl/ ({tlScripts.length})</span>
                  <span className="ml-auto text-[10px]">{showTlScripts ? "▾" : "▸"}</span>
                </button>
                {showTlScripts && (
                  <div className="pl-3 space-y-0.5 mt-0.5">
                    {tlScripts.map((sc) => (
                      <button
                        key={sc.rel_path}
                        type="button"
                        onClick={() => void openFile(sc.rel_path)}
                        className={`win98-plain-btn w-full text-left px-1.5 py-0.5 text-[10px] flex items-center gap-1 rounded-sm ${
                          sc.rel_path === activeFile
                            ? "bg-[var(--ui-selection-bg)] text-[var(--ui-selection-text)]"
                            : "text-[var(--ui-text-muted)] ui-row-hover"
                        }`}
                      >
                        <SilkIcon name="script" size={12} />
                        <span className="truncate">{sc.rel_path}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {sidebarTab === "images" && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <SilkIcon name="magnifier" size={13} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="태그 검색 (bg, sylvie...)"
                className="flex-1 min-w-0 h-[22px] px-1.5"
              />
            </div>

            <div className="flex gap-1">
              {(
                [
                  ["game", `게임 (${gameImgCount})`],
                  ["gui", `GUI (${guiImgCount})`],
                  ["all", "전체"],
                ] as const
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setImageFilter(mode)}
                  className={`win98-btn-compact flex-1 !px-1 !min-h-[20px] text-[10px] ${
                    imageFilter === mode ? "is-active text-[var(--ui-accent)]" : ""
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="text-[10px] ui-tip py-0.5 px-1.5">
              클릭: 확대 보기 · 코드로 드래그: 삽입 추천
            </div>

            <div className="space-y-2">
              {filteredImages.map((img) => renderImageCard(img))}
              {filteredImages.length === 0 && (
                <div className="text-center text-[11px] ui-muted py-6">일치하는 이미지가 없습니다.</div>
              )}
            </div>
          </div>
        )}

        {sidebarTab === "audio" && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold text-[var(--ui-accent)] px-1 border-b border-[var(--ui-border)] pb-1">
              오디오 파일 ({projectIndex?.audio.length ?? 0}) · 드래그 가능
            </div>
            {(projectIndex?.audio ?? []).map((a) => {
              const isPlaying = playingAudio === a.rel_path;
              return (
                <div
                  key={a.rel_path}
                  draggable
                  onDragStart={(e) => setDragPayload(e, { kind: "audio", relPath: a.rel_path, name: a.name })}
                  className="win98-raised p-1.5 space-y-1 cursor-grab active:cursor-grabbing"
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="win98-btn-compact !px-1 !min-h-[20px]"
                      onClick={() => toggleAudioPreview(a.rel_path, a.abs_path)}
                      title={isPlaying ? "미리듣기 정지" : "미리듣기 재생"}
                    >
                      <SilkIcon name={isPlaying ? "control_stop_blue" : "control_play_blue"} size={12} />
                    </button>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold truncate">{a.name}</div>
                      <div className="text-[9px] ui-muted font-mono truncate">{a.rel_path}</div>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="win98-btn-compact flex-1 !min-h-[19px] text-[10px]"
                      onClick={() =>
                        void insertAtCursor({
                          op: "insert_kind_after",
                          after_line: cursorLine,
                          indent: activeIndent,
                          kind: {
                            type: "audio",
                            action: "play",
                            channel: "music",
                            file: a.rel_path,
                            fadein: "1.0",
                            fadeout: null,
                            loop_audio: null,
                          },
                        })
                      }
                    >
                      <SilkIcon name="music" size={11} /> BGM 삽입
                    </button>
                    <button
                      type="button"
                      className="win98-btn-compact flex-1 !min-h-[19px] text-[10px]"
                      onClick={() =>
                        void insertAtCursor({
                          op: "insert_kind_after",
                          after_line: cursorLine,
                          indent: activeIndent,
                          kind: {
                            type: "audio",
                            action: "play",
                            channel: "sound",
                            file: a.rel_path,
                            fadein: null,
                            fadeout: null,
                            loop_audio: null,
                          },
                        })
                      }
                    >
                      <SilkIcon name="sound" size={11} /> 효과음
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {sidebarTab === "characters" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5 border-b border-[var(--ui-border)] pb-1">
              <span className="text-[10px] font-bold text-[var(--ui-accent)]">
                캐릭터 ({projectIndex?.characters.length ?? 0})
              </span>
              <button
                type="button"
                className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 text-[10px]"
                onClick={() => setShowAddChar((v) => !v)}
              >
                <SilkIcon name="add" size={11} /> 추가
              </button>
            </div>

            {showAddChar && (
              <div className="win98-raised p-1.5 space-y-1.5">
                <input value={newVar} onChange={(e) => setNewVar(e.target.value)} placeholder="변수명 (예: e)" className="w-full h-[22px] px-1" />
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="표시 이름 (예: Eileen)" className="w-full h-[22px] px-1" />
                <div className="flex gap-1">
                  <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} className="w-8 h-[22px]" />
                  <input value={newImgTag} onChange={(e) => setNewImgTag(e.target.value)} placeholder="이미지 태그(선택)" className="flex-1 min-w-0 h-[22px] px-1" />
                </div>
                <button type="button" className="win98-btn-compact w-full win98-btn-primary" onClick={() => void handleAddCharacter()}>
                  Character 정의 삽입
                </button>
              </div>
            )}

            {(projectIndex?.characters ?? []).map((ch) => (
              <div
                key={`${ch.file}:${ch.var_name}:${ch.line}`}
                draggable
                onDragStart={(e) =>
                  setDragPayload(e, { kind: "character", varName: ch.var_name, displayName: ch.display_name })
                }
                className="win98-raised p-1.5 space-y-1 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-3 h-3 border border-[var(--ui-border-strong)] shrink-0"
                    style={{ backgroundColor: ch.color ?? "#808080" }}
                  />
                  <span className="text-[11px] font-bold truncate">{ch.display_name}</span>
                  <code className="ml-auto px-1 ui-code-chip text-[10px] text-[var(--ui-accent)]">
                    {ch.var_name}
                  </code>
                </div>
                <div className="flex items-center justify-between text-[10px] ui-muted">
                  <span>대사 {charCounts[ch.var_name] ?? 0}줄</span>
                  <button
                    type="button"
                    className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[10px]"
                    onClick={() => void openFile(ch.file, ch.line)}
                  >
                    정의 이동 (L{ch.line})
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
