import {
  ArrowDown,
  ArrowUp,
  CornerDownRight,
  GitFork,
  Hash,
  Image as ImageIcon,
  MessageSquare,
  Music,
  Plus,
  Terminal,
  Trash2,
  User,
} from "lucide-react";
import type { BlockKind, ScriptBlock } from "../lib/types";
import { useEditorStore } from "../store/editorStore";

function badgeFor(kind: BlockKind) {
  switch (kind.type) {
    case "label":
      return { label: "라벨", cls: "bg-purple-500/20 text-purple-300 border-purple-500/30", Icon: Hash };
    case "scene":
      return { label: "배경", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30", Icon: ImageIcon };
    case "show":
      return { label: "등장", cls: "bg-sky-500/20 text-sky-300 border-sky-500/30", Icon: User };
    case "hide":
      return { label: "퇴장", cls: "bg-slate-500/20 text-slate-300 border-slate-500/30", Icon: User };
    case "audio":
      return { label: kind.channel === "music" ? "BGM" : "SFX", cls: "bg-pink-500/20 text-pink-300 border-pink-500/30", Icon: Music };
    case "dialogue":
      return { label: kind.speaker ? kind.speaker : "나레이션", cls: "bg-indigo-500/20 text-indigo-200 border-indigo-500/30", Icon: MessageSquare };
    case "menu":
      return { label: "선택지", cls: "bg-amber-500/20 text-amber-300 border-amber-500/30", Icon: GitFork };
    case "jump":
    case "call":
    case "return":
      return { label: kind.type.toUpperCase(), cls: "bg-teal-500/20 text-teal-300 border-teal-500/30", Icon: CornerDownRight };
    case "define_character":
      return { label: "캐릭터", cls: "bg-violet-500/20 text-violet-300 border-violet-500/30", Icon: User };
    case "define_image":
      return { label: "이미지", cls: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30", Icon: ImageIcon };
    default:
      return { label: "코드", cls: "bg-slate-700/40 text-slate-400 border-slate-600/40", Icon: Terminal };
  }
}

function summarizeBlock(block: ScriptBlock): string {
  const k = block.kind;
  switch (k.type) {
    case "label":
      return k.name;
    case "scene":
      return `${k.image_spec}${k.transition ? ` (${k.transition})` : ""}`;
    case "show":
      return `${k.image_spec}${k.position ? ` @ ${k.position}` : ""}`;
    case "hide":
      return k.tag;
    case "audio":
      return k.action === "stop" ? `stop ${k.channel}` : `${k.file ?? ""}`;
    case "dialogue":
      return k.text;
    case "menu":
      return `${k.choices.length}개 선택지: ${k.choices.map((c) => c.text).join(" / ")}`;
    case "jump":
    case "call":
      return k.target;
    case "return":
      return "흐름 반환 (return)";
    case "define_character":
      return `${k.var_name} = "${k.display_name}"`;
    case "define_image":
      return `${k.tag} ${k.attrs.join(" ")}`;
    case "raw_code":
      return k.summary || block.raw_text.trim();
  }
}

export function ScenarioBlockList() {
  const { blocks, selectedBlockIndex, cursorLine, projectIndex, selectBlock, applyEdit } = useEditorStore();

  const currentBlock = selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined;
  const insertAfter = currentBlock?.end_line ?? cursorLine;
  const insertIndent = currentBlock?.kind.type === "label" ? currentBlock.indent + 4 : (currentBlock?.indent ?? 4);

  const quickInsert = async (kind: BlockKind, indentOverride?: number) => {
    await applyEdit(
      {
        op: "insert_kind_after",
        after_line: insertAfter,
        indent: indentOverride ?? insertIndent,
        kind,
      },
      insertAfter + 1,
    );
  };

  const firstBg = projectIndex?.images.find((i) => i.tag === "bg")?.spec ?? "bg classroom";
  const firstChar = projectIndex?.images.find((i) => i.tag !== "bg")?.spec ?? "eileen happy";
  const firstSpeaker = projectIndex?.characters[0]?.var_name ?? null;
  const firstMusic = projectIndex?.audio[0]?.rel_path ?? "audio/bgm_morning.wav";

  return (
    <div className="flex flex-col h-full min-h-0 bg-studio-panel">
      {/* Quick insert bar */}
      <div className="px-2 py-1.5 border-b border-studio-border flex flex-wrap items-center gap-1 shrink-0 bg-studio-bg/50">
        <span className="text-[10px] text-studio-muted pr-1 flex items-center gap-0.5 shrink-0">
          <Plus className="w-3 h-3" /> 삽입:
        </span>
        <button
          onClick={() =>
            void quickInsert({ type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사를 입력하세요.", transition: null })
          }
          className="px-2 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/35 shrink-0 transition"
        >
          대사
        </button>
        <button
          onClick={() => void quickInsert({ type: "scene", image_spec: firstBg, transition: "fade" })}
          className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/35 shrink-0 transition"
        >
          배경
        </button>
        <button
          onClick={() => void quickInsert({ type: "show", image_spec: firstChar, position: "center", transition: "dissolve" })}
          className="px-2 py-0.5 rounded text-[10px] bg-sky-500/20 text-sky-200 hover:bg-sky-500/35 shrink-0 transition"
        >
          캐릭터
        </button>
        <button
          onClick={() =>
            void quickInsert({
              type: "menu",
              caption: null,
              choices: [
                { text: "선택지 A", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
                { text: "선택지 B", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
              ],
            })
          }
          className="px-2 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-200 hover:bg-amber-500/35 shrink-0 transition"
        >
          선택지
        </button>
        <button
          onClick={() =>
            void quickInsert({
              type: "audio",
              action: "play",
              channel: "music",
              file: firstMusic,
              fadein: "1.0",
              fadeout: null,
              loop_audio: null,
            })
          }
          className="px-2 py-0.5 rounded text-[10px] bg-pink-500/20 text-pink-200 hover:bg-pink-500/35 shrink-0 transition"
        >
          음악
        </button>
        <button
          onClick={() => void quickInsert({ type: "label", name: "new_scene" }, 0)}
          className="px-2 py-0.5 rounded text-[10px] bg-purple-500/20 text-purple-200 hover:bg-purple-500/35 shrink-0 transition"
        >
          라벨
        </button>
        <button
          onClick={() => void quickInsert({ type: "jump", target: "start" })}
          className="px-2 py-0.5 rounded text-[10px] bg-teal-500/20 text-teal-200 hover:bg-teal-500/35 shrink-0 transition"
        >
          점프
        </button>
      </div>

      {/* Block List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {blocks.map((block, idx) => {
          const isSelected = idx === selectedBlockIndex;
          const isComment = block.kind.type === "raw_code" && block.kind.summary.trim().startsWith("#");
          const { label, cls, Icon } = badgeFor(block.kind);
          const summary = summarizeBlock(block);
          return (
            <div
              key={`${block.start_line}-${block.end_line}-${idx}`}
              onClick={() => selectBlock(idx)}
              style={{ marginLeft: `${Math.min(block.indent * 3, 24)}px` }}
              className={`group rounded-lg px-2 py-1.5 border cursor-pointer flex items-center gap-2 transition ${
                isSelected
                  ? "bg-indigo-600/20 border-indigo-400/70 shadow-sm"
                  : isComment
                    ? "bg-transparent border-transparent hover:bg-studio-surface/40 opacity-65"
                    : "bg-studio-surface/55 border-studio-border/80 hover:border-slate-500/70"
              }`}
            >
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 flex items-center gap-1 ${cls}`}>
                <Icon className="w-2.5 h-2.5" />
                {label}
              </span>
              <span className="text-xs text-slate-200 truncate flex-1">{summary}</span>
              <span className="text-[10px] text-studio-muted/60 font-mono shrink-0 group-hover:hidden">
                L{block.start_line}
              </span>
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const prev = blocks[idx - 1];
                    if (!prev) return;
                    void applyEdit(
                      {
                        op: "move",
                        src_start: block.start_line,
                        src_end: block.end_line,
                        target_after_line: prev.start_line - 1,
                      },
                      prev.start_line,
                    );
                  }}
                  disabled={idx === 0}
                  className="p-0.5 rounded hover:bg-studio-elevated text-slate-300 disabled:opacity-25"
                  title="위로 이동"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = blocks[idx + 1];
                    if (!next) return;
                    void applyEdit(
                      {
                        op: "move",
                        src_start: block.start_line,
                        src_end: block.end_line,
                        target_after_line: next.end_line,
                      },
                      next.start_line,
                    );
                  }}
                  disabled={idx === blocks.length - 1}
                  className="p-0.5 rounded hover:bg-studio-elevated text-slate-300 disabled:opacity-25"
                  title="아래로 이동"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void applyEdit(
                      { op: "delete", start_line: block.start_line, end_line: block.end_line },
                      Math.max(1, block.start_line - 1),
                    );
                  }}
                  className="p-0.5 rounded hover:bg-rose-600/40 text-rose-300"
                  title="삭제"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
