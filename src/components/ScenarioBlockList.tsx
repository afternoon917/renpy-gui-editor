import { useEffect, useRef, useState } from "react";
import type { BlockKind, ScriptBlock } from "../lib/types";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";

function badgeFor(kind: BlockKind): { label: string; icon: SilkIconName; tint: string } {
  switch (kind.type) {
    case "label":
      return { label: "라벨", icon: "flag_purple", tint: "text-[var(--ui-badge-purple)]" };
    case "scene":
      return { label: "배경", icon: "flag_green", tint: "text-[var(--ui-badge-green)]" };
    case "show":
      return { label: "등장", icon: "flag_blue", tint: "text-[var(--ui-badge-blue)]" };
    case "hide":
      return { label: "퇴장", icon: "user", tint: "text-[var(--ui-text-muted)]" };
    case "transition":
      return { label: "전환", icon: "wand", tint: "text-[var(--ui-badge-amber)]" };
    case "audio":
      return { label: kind.channel === "music" ? "BGM" : "SFX", icon: kind.channel === "music" ? "music" : "sound", tint: "text-[var(--ui-badge-pink)]" };
    case "dialogue":
      return { label: kind.speaker ?? "나레이션", icon: "comment", tint: "text-[var(--ui-badge-blue)]" };
    case "menu":
      return { label: "선택지", icon: "flag_orange", tint: "text-[var(--ui-badge-orange)]" };
    case "jump":
    case "call":
    case "return":
      return { label: kind.type.toUpperCase(), icon: "flag_red", tint: "text-[var(--ui-badge-red)]" };
    case "define_character":
      return { label: "캐릭터", icon: "group", tint: "text-[var(--ui-badge-purple)]" };
    case "define_image":
      return { label: "이미지", icon: "image", tint: "text-[var(--ui-badge-teal)]" };
    default:
      return { label: "코드", icon: "script_code", tint: "text-[var(--ui-text-muted)]" };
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
    case "transition":
      return `with ${k.effect}`;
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
      return "return";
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
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropOverIdx, setDropOverIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedBlockIndex === null) return;
    const el = listRef.current?.querySelector(`[data-block-idx="${selectedBlockIndex}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [selectedBlockIndex]);

  const currentBlock = selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined;
  const insertAfter = currentBlock?.end_line ?? cursorLine;
  const insertIndent = currentBlock?.kind.type === "label" ? currentBlock.indent + 4 : (currentBlock?.indent ?? 4);

  const quickInsert = async (kind: BlockKind, indentOverride?: number) => {
    await applyEdit(
      { op: "insert_kind_after", after_line: insertAfter, indent: indentOverride ?? insertIndent, kind },
      insertAfter + 1,
    );
  };

  const firstBg = projectIndex?.images.find((i) => !i.is_gui && i.tag === "bg")?.spec ?? "bg lecturehall";
  const firstChar = projectIndex?.images.find((i) => !i.is_gui && i.tag !== "bg")?.spec ?? "sylvie green normal";
  const firstSpeaker = projectIndex?.characters[0]?.var_name ?? null;
  const firstMusic = projectIndex?.audio[0]?.rel_path ?? "illurock.opus";

  const handleDropOnBlock = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      setDropOverIdx(null);
      return;
    }
    const src = blocks[dragIdx];
    const tgt = blocks[targetIdx];
    setDragIdx(null);
    setDropOverIdx(null);
    if (!src || !tgt) return;
    const afterLine = dragIdx < targetIdx ? tgt.end_line : tgt.start_line - 1;
    void applyEdit(
      { op: "move", src_start: src.start_line, src_end: src.end_line, target_after_line: afterLine },
      tgt.start_line,
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--ui-surface)] p-0.5 gap-0.5">
      <div className="win98-titlebar-inactive px-2 py-0.5 text-[10px] flex items-center justify-between shrink-0">
        <span className="inline-flex items-center gap-1">
          <SilkIcon name="application_view_list" size={12} />
          시나리오 블록 (드래그로 순서 변경)
        </span>
        <span className="font-mono">{blocks.length}개</span>
      </div>

      {/* Quick insert bar */}
      <div className="px-1 py-1 flex flex-wrap items-center gap-1 shrink-0 border-b border-[var(--ui-border)]">
        <button
          type="button"
          className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
          onClick={() => void quickInsert({ type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사", transition: null })}
        >
          <SilkIcon name="comment" size={11} /> 대사
        </button>
        <button
          type="button"
          className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
          onClick={() => void quickInsert({ type: "scene", image_spec: firstBg, transition: "fade" })}
        >
          <SilkIcon name="image" size={11} /> 배경
        </button>
        <button
          type="button"
          className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
          onClick={() => void quickInsert({ type: "show", image_spec: firstChar, position: "center", transition: "dissolve" })}
        >
          <SilkIcon name="user" size={11} /> 캐릭터
        </button>
        <button
          type="button"
          className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
          onClick={() =>
            void quickInsert({
              type: "menu",
              caption: null,
              caption_speaker: null,
              choices: [
                { text: "선택지 A", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
                { text: "선택지 B", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
              ],
            })
          }
        >
          <SilkIcon name="flag_orange" size={11} /> 선택지
        </button>
        <button
          type="button"
          className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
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
        >
          <SilkIcon name="music" size={11} /> 음악
        </button>
        <button
          type="button"
          className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
          onClick={() => void quickInsert({ type: "label", name: "new_scene" }, 0)}
        >
          <SilkIcon name="flag_purple" size={11} /> 라벨
        </button>
        <button
          type="button"
          className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
          onClick={() => void quickInsert({ type: "jump", target: "start" })}
        >
          <SilkIcon name="flag_red" size={11} /> 점프
        </button>
      </div>

      {/* Block List */}
      <div ref={listRef} className="win98-inset flex-1 overflow-y-auto p-1 space-y-0.5">
        {blocks.map((block, idx) => {
          const isSelected = idx === selectedBlockIndex;
          const isComment = block.kind.type === "raw_code" && block.kind.summary.trim().startsWith("#");
          const { label, icon, tint } = badgeFor(block.kind);
          const summary = summarizeBlock(block);
          return (
            <div
              key={`${block.start_line}-${block.end_line}-${idx}`}
              data-block-idx={idx}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => {
                e.preventDefault();
                setDropOverIdx(idx);
              }}
              onDragLeave={() => setDropOverIdx((cur) => (cur === idx ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnBlock(idx);
              }}
              onClick={() => selectBlock(idx)}
              style={{ marginLeft: `${Math.min(block.indent * 3, 20)}px` }}
              className={`group px-1.5 py-1 cursor-pointer flex items-center gap-1.5 text-[11px] border rounded-sm ${
                dropOverIdx === idx
                  ? "border-t-2 border-t-[var(--ui-accent)] bg-[var(--ui-hover-bg)]"
                  : isSelected
                    ? "bg-[var(--ui-selection-bg)] text-[var(--ui-selection-text)] border-[var(--ui-selection-bg)]"
                    : isComment
                      ? "bg-transparent border-transparent text-[var(--ui-success)] ui-row-hover"
                      : "bg-[var(--ui-surface-alt)] border-[var(--ui-border)] text-[var(--ui-text)] ui-row-hover"
              }`}
            >
              <span
                className={`inline-flex items-center gap-0.5 text-[10px] font-bold shrink-0 px-1 border rounded-sm ${
                  isSelected ? "bg-white/20 text-white border-white/40" : `ui-badge ${tint}`
                }`}
              >
                <SilkIcon name={icon} size={11} />
                {label}
              </span>
              <span className="truncate flex-1">{summary}</span>
              <span className={`text-[9px] font-mono shrink-0 group-hover:hidden ${isSelected ? "text-white/80" : "ui-muted"}`}>
                L{block.start_line}
              </span>
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const prev = blocks[idx - 1];
                    if (!prev) return;
                    void applyEdit(
                      { op: "move", src_start: block.start_line, src_end: block.end_line, target_after_line: prev.start_line - 1 },
                      prev.start_line,
                    );
                  }}
                  disabled={idx === 0}
                  className="win98-btn-compact !min-h-[16px] !px-0.5"
                  title="위로 이동"
                >
                  <SilkIcon name="arrow_up" size={11} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = blocks[idx + 1];
                    if (!next) return;
                    void applyEdit(
                      { op: "move", src_start: block.start_line, src_end: block.end_line, target_after_line: next.end_line },
                      next.start_line,
                    );
                  }}
                  disabled={idx === blocks.length - 1}
                  className="win98-btn-compact !min-h-[16px] !px-0.5"
                  title="아래로 이동"
                >
                  <SilkIcon name="arrow_down" size={11} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void applyEdit({ op: "delete", start_line: block.start_line, end_line: block.end_line }, Math.max(1, block.start_line - 1));
                  }}
                  className="win98-btn-compact !min-h-[16px] !px-0.5"
                  title="삭제"
                >
                  <SilkIcon name="delete" size={11} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
