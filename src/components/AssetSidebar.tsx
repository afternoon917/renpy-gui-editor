import { useRef, useState } from "react";
import { FileCode2, Hash, Image as ImageIcon, Music, Pause, Play, Plus, Search, Users } from "lucide-react";
import { assetUrl } from "../lib/api";
import { useEditorStore, type SidebarTab } from "../store/editorStore";

export function AssetSidebar() {
  const {
    projectIndex,
    activeFile,
    cursorLine,
    blocks,
    sidebarTab,
    setSidebarTab,
    openFile,
    applyEdit,
  } = useEditorStore();

  const [query, setQuery] = useState("");
  const [playingAudio, setPlayingAudio] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [showAddChar, setShowAddChar] = useState(false);
  const [newVar, setNewVar] = useState("h");
  const [newName, setNewName] = useState("하늘");
  const [newColor, setNewColor] = useState("#f9a8d4");
  const [newImgTag, setNewImgTag] = useState("");

  const activeIndent = blocks.find((b) => cursorLine >= b.start_line && cursorLine <= b.end_line)?.indent ?? 4;

  const insertAtCursor = async (kind: Parameters<typeof applyEdit>[0]) => {
    await applyEdit(kind, cursorLine + 1);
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

  const filteredImages = (projectIndex?.images ?? []).filter(
    (img) =>
      img.spec.toLowerCase().includes(query.toLowerCase()) ||
      img.rel_path.toLowerCase().includes(query.toLowerCase()),
  );

  const tabs: { id: SidebarTab; label: string; icon: typeof FileCode2 }[] = [
    { id: "files", label: "스크립트", icon: FileCode2 },
    { id: "images", label: "이미지", icon: ImageIcon },
    { id: "audio", label: "오디오", icon: Music },
    { id: "characters", label: "캐릭터", icon: Users },
  ];

  return (
    <aside className="w-[248px] shrink-0 border-r border-studio-border bg-studio-panel flex flex-col min-h-0">
      <div className="grid grid-cols-4 border-b border-studio-border bg-studio-bg/50">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = sidebarTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSidebarTab(t.id)}
              className={`py-2.5 flex flex-col items-center gap-0.5 text-[10px] font-medium border-b-2 transition ${
                active
                  ? "border-indigo-500 text-white bg-studio-panel"
                  : "border-transparent text-studio-muted hover:text-slate-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {sidebarTab === "files" && (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-studio-muted uppercase tracking-wider px-1">
              game/ 스크립트 ({projectIndex?.scripts.length ?? 0})
            </div>
            {(projectIndex?.scripts ?? []).map((script) => {
              const isOpen = script.rel_path === activeFile;
              return (
                <div key={script.rel_path} className="space-y-0.5">
                  <button
                    onClick={() => void openFile(script.rel_path)}
                    className={`w-full text-left px-2 py-1.5 rounded-md text-xs flex items-center gap-1.5 transition ${
                      isOpen
                        ? "bg-indigo-600/25 text-indigo-100 font-semibold ring-1 ring-indigo-500/40"
                        : "text-slate-300 hover:bg-studio-surface"
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                    <span className="truncate">{script.rel_path}</span>
                  </button>
                  {script.labels.length > 0 && (
                    <div className="pl-4 space-y-0.5">
                      {script.labels.map((lbl) => (
                        <button
                          key={`${script.rel_path}:${lbl.name}:${lbl.line}`}
                          onClick={() => void openFile(script.rel_path, lbl.line)}
                          className="w-full text-left px-2 py-1 rounded text-[11px] text-studio-muted hover:text-white hover:bg-studio-surface/70 flex items-center justify-between gap-1 transition"
                        >
                          <span className="flex items-center gap-1 truncate">
                            <Hash className="w-3 h-3 text-purple-400 shrink-0" />
                            <span className="truncate">{lbl.name}</span>
                          </span>
                          <span className="text-[10px] opacity-60">L{lbl.line}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {sidebarTab === "images" && (
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-studio-muted absolute left-2.5 top-2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="이미지 태그 검색 (예: bg, eileen)"
                className="w-full pl-8 pr-2.5 py-1.5 rounded-md bg-studio-bg border border-studio-border text-xs text-slate-100 placeholder:text-studio-muted/70 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-2">
              {filteredImages.map((img) => {
                const url = assetUrl(img.abs_path, projectIndex?.game_path);
                const isBg = img.tag === "bg";
                return (
                  <div
                    key={img.rel_path}
                    className="rounded-lg border border-studio-border bg-studio-surface/60 overflow-hidden"
                  >
                    <div className="h-24 bg-[#0a0e16] flex items-center justify-center overflow-hidden">
                      {url ? (
                        <img
                          src={url}
                          alt={img.spec}
                          className={isBg ? "w-full h-full object-cover" : "h-full object-contain"}
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-studio-muted" />
                      )}
                    </div>
                    <div className="p-2 space-y-1.5">
                      <div className="text-xs font-mono text-slate-100 truncate" title={img.spec}>
                        {img.spec}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <button
                          onClick={() =>
                            void insertAtCursor({
                              op: "insert_kind_after",
                              after_line: cursorLine,
                              indent: activeIndent,
                              kind: { type: "scene", image_spec: img.spec, transition: "fade" },
                            })
                          }
                          className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-600/25 text-emerald-300 hover:bg-emerald-600/40 transition"
                        >
                          scene
                        </button>
                        {(["left", "center", "right"] as const).map((pos) => (
                          <button
                            key={pos}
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
                            className="px-1.5 py-0.5 rounded text-[10px] bg-sky-600/25 text-sky-300 hover:bg-sky-600/40 transition"
                          >
                            {pos === "left" ? "좌" : pos === "center" ? "중" : "우"}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {sidebarTab === "audio" && (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-studio-muted px-1">
              오디오 파일 ({projectIndex?.audio.length ?? 0})
            </div>
            {(projectIndex?.audio ?? []).map((a) => {
              const isPlaying = playingAudio === a.rel_path;
              return (
                <div
                  key={a.rel_path}
                  className="p-2 rounded-lg border border-studio-border bg-studio-surface/60 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleAudioPreview(a.rel_path, a.abs_path)}
                      className="w-6 h-6 rounded-full bg-pink-500/20 text-pink-300 hover:bg-pink-500/40 flex items-center justify-center shrink-0 transition"
                      title={isPlaying ? "미리듣기 정지" : "미리듣기 재생"}
                    >
                      {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">{a.name}</div>
                      <div className="text-[10px] text-studio-muted truncate">{a.rel_path}</div>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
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
                      className="flex-1 py-1 rounded text-[10px] bg-pink-500/20 text-pink-200 hover:bg-pink-500/35 transition"
                    >
                      BGM 삽입
                    </button>
                    <button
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
                      className="flex-1 py-1 rounded text-[10px] bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/35 transition"
                    >
                      효과음 삽입
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {sidebarTab === "characters" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold text-studio-muted">
                캐릭터 정의 ({projectIndex?.characters.length ?? 0})
              </span>
              <button
                onClick={() => setShowAddChar((v) => !v)}
                className="text-[11px] text-indigo-300 hover:text-white flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3" /> 추가
              </button>
            </div>

            {showAddChar && (
              <div className="p-2.5 rounded-lg border border-indigo-500/40 bg-studio-bg space-y-2">
                <input
                  value={newVar}
                  onChange={(e) => setNewVar(e.target.value)}
                  placeholder="변수명 (예: h)"
                  className="w-full px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs text-white"
                />
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="표시 이름 (예: 하늘)"
                  className="w-full px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs text-white"
                />
                <div className="flex gap-2">
                  <input
                    type="color"
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className="w-8 h-7 rounded bg-transparent border border-studio-border cursor-pointer"
                  />
                  <input
                    value={newImgTag}
                    onChange={(e) => setNewImgTag(e.target.value)}
                    placeholder="이미지 태그(선택)"
                    className="flex-1 min-w-0 px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs text-white"
                  />
                </div>
                <button
                  onClick={() => void handleAddCharacter()}
                  className="w-full py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  파일 상단에 Character 삽입
                </button>
              </div>
            )}

            {(projectIndex?.characters ?? []).map((ch) => (
              <button
                key={`${ch.file}:${ch.var_name}:${ch.line}`}
                onClick={() => void openFile(ch.file, ch.line)}
                className="w-full text-left p-2 rounded-lg border border-studio-border bg-studio-surface/60 hover:border-indigo-500/50 transition space-y-1"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                    style={{ backgroundColor: ch.color ?? "#94a3b8" }}
                  />
                  <span className="text-xs font-semibold text-white truncate">{ch.display_name}</span>
                  <code className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-studio-bg text-indigo-300">
                    {ch.var_name}
                  </code>
                </div>
                <div className="text-[10px] text-studio-muted flex justify-between">
                  <span>tag: {ch.image_tag ?? "-"}</span>
                  <span>{ch.file}:L{ch.line}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
