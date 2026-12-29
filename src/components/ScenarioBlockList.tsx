import { useEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing } from "../lib/a11y";
import type { BlockKind, ScriptBlock } from "../lib/types";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";
import { MenuButton } from "./ui/MenuButton";

export function BlockInsertMenuButton() {
  const blocks = useEditorStore((s) => s.blocks);
  const selectedBlockIndex = useEditorStore((s) => s.selectedBlockIndex);
  const cursorLine = useEditorStore((s) => s.cursorLine);
  const projectIndex = useEditorStore((s) => s.projectIndex);
  const applyEdit = useEditorStore((s) => s.applyEdit);
  const announce = useUiOverlayStore((s) => s.announce);

  const currentBlock = selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined;
  const insertAfter = currentBlock?.end_line ?? cursorLine;
  const insertIndent = currentBlock?.kind.type === "label" ? currentBlock.indent + 4 : (currentBlock?.indent ?? 4);

  const firstBg = projectIndex?.images.find((i) => !i.is_gui && i.tag === "bg")?.spec ?? "bg lecturehall";
  const firstChar = projectIndex?.images.find((i) => !i.is_gui && i.tag !== "bg")?.spec ?? "sylvie green normal";
  const firstSpeaker = projectIndex?.characters[0]?.var_name ?? null;
  const firstMusic = projectIndex?.audio[0]?.rel_path ?? "illurock.opus";

  const quickInsert = async (kind: BlockKind, indentOverride?: number) => {
    await applyEdit(
      { op: "insert_kind_after", after_line: insertAfter, indent: indentOverride ?? insertIndent, kind },
      insertAfter + 1,
    );
    announce("새 이벤트가 추가되었습니다");
  };

  const items = [
    {
      id: "ins-dialogue",
      label: "대사",
      shortcut: "Ins",
      icon: "comment" as const,
      onSelect: () => void quickInsert({ type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사", transition: null }),
    },
    {
      id: "ins-scene",
      label: "배경 전환 (scene)",
      icon: "image" as const,
      onSelect: () => void quickInsert({ type: "scene", image_spec: firstBg, transition: "fade" }),
    },
    {
      id: "ins-show",
      label: "캐릭터 등장 (show)",
      icon: "user" as const,
      onSelect: () => void quickInsert({ type: "show", image_spec: firstChar, position: "center", transition: "dissolve" }),
    },
    {
      id: "ins-menu",
      label: "선택지 분기 (menu)",
      icon: "flag_orange" as const,
      onSelect: () =>
        void quickInsert({
          type: "menu",
          caption: null,
          caption_speaker: null,
          choices: [
            { text: "선택지 A", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
            { text: "선택지 B", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
          ],
        }),
    },
    { type: "separator" as const },
    {
      id: "ins-bgm",
      label: "BGM 재생 (play music)",
      icon: "music" as const,
      onSelect: () =>
        void quickInsert({
          type: "audio",
          action: "play",
          channel: "music",
          file: firstMusic,
          fadein: "1.0",
          fadeout: null,
          loop_audio: null,
        }),
    },
    {
      id: "ins-sfx",
      label: "효과음 재생 (play sound)",
      icon: "sound" as const,
      onSelect: () =>
        void quickInsert({
          type: "audio",
          action: "play",
          channel: "sound",
          file: firstMusic,
          fadein: null,
          fadeout: null,
          loop_audio: null,
        }),
    },
    { type: "separator" as const },
    {
      id: "ins-label",
      label: "새 라벨 (label)",
      icon: "flag_purple" as const,
      onSelect: () => void quickInsert({ type: "label", name: "new_scene" }, 0),
    },
    {
      id: "ins-jump",
      label: "장면 점프 (jump)",
      icon: "flag_red" as const,
      onSelect: () => void quickInsert({ type: "jump", target: "start" }),
    },
    { type: "separator" as const },
    {
      id: "ins-trans",
      label: "화면 전환 (with dissolve)",
      icon: "wand" as const,
      onSelect: () => void quickInsert({ type: "transition", effect: "dissolve" }),
    },
    {
      id: "ins-hide",
      label: "캐릭터 퇴장 (hide)",
      icon: "user" as const,
      onSelect: () => void quickInsert({ type: "hide", tag: firstChar.split(" ")[0] ?? "sylvie", transition: "dissolve" }),
    },
  ];

  return (
    <MenuButton
      ariaLabel="이벤트 추가"
      title="이벤트 추가"
      icon="add"
      align="right"
      showCaret={false}
      items={items}
      className="win98-plain-btn ui-pane-hdr-btn"
    />
  );
}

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
  const { activeFile, blocks, selectedBlockIndex, cursorLine, projectIndex, selectBlock, applyEdit } = useEditorStore();
  const ensurePaneVisible = useLayoutStore((s) => s.ensurePaneVisible);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const requestFocus = useUiOverlayStore((s) => s.requestFocus);
  const focusRequest = useUiOverlayStore((s) => s.focusRequest);
  const announce = useUiOverlayStore((s) => s.announce);

  const [folded, setFolded] = useState<Set<string>>(new Set());
  const seenLabels = new Map<string, number>();
  const visible: number[] = [];
  let currentLabelKey: string | null = null;
  const owners: (string | null)[] = blocks.map((block, index) => {
    if (block.kind.type === "label") {
      const count = (seenLabels.get(block.kind.name) ?? 0) + 1;
      seenLabels.set(block.kind.name, count);
      currentLabelKey = count === 1 ? block.kind.name : `${block.kind.name}#${count}`;
      visible.push(index);
      return currentLabelKey;
    }
    if (!currentLabelKey || !folded.has(currentLabelKey)) visible.push(index);
    return currentLabelKey;
  });
  useEffect(() => setFolded(new Set()), [activeFile]);
  useEffect(() => {
    if (selectedBlockIndex === null) return;
    const b = blocks[selectedBlockIndex];
    const ownerKey = owners[selectedBlockIndex];
    if (b && b.kind.type !== "label" && ownerKey && folded.has(ownerKey)) {
      setFolded((prev) => {
        if (!prev.has(ownerKey)) return prev;
        const next = new Set(prev);
        next.delete(ownerKey);
        return next;
      });
    }
  }, [selectedBlockIndex, blocks]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropOverIdx, setDropOverIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedBlockIndex === null) return;
    const el = listRef.current?.querySelector(`[data-block-idx="${selectedBlockIndex}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [selectedBlockIndex, folded]);

  useEffect(() => {
    if (focusRequest?.target !== "blocks") return;
    const targetIdx = useEditorStore.getState().selectedBlockIndex ?? 0;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-block-idx="${targetIdx}"]`);
    el?.focus();
    useUiOverlayStore.getState().clearFocusRequest();
  }, [focusRequest]);

  const currentBlock = selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined;
  const insertAfter = currentBlock?.end_line ?? cursorLine;
  const insertIndent = currentBlock?.kind.type === "label" ? currentBlock.indent + 4 : (currentBlock?.indent ?? 4);

  const quickInsert = async (kind: BlockKind, indentOverride?: number) => {
    const ok = await applyEdit(
      { op: "insert_kind_after", after_line: insertAfter, indent: indentOverride ?? insertIndent, kind },
      insertAfter + 1,
    );
    if (ok) announce("새 블록이 삽입되었습니다");
  };

  const firstBg = projectIndex?.images.find((i) => !i.is_gui && i.tag === "bg")?.spec ?? "bg lecturehall";
  const firstChar = projectIndex?.images.find((i) => !i.is_gui && i.tag !== "bg")?.spec ?? "sylvie green normal";
  const firstSpeaker = projectIndex?.characters[0]?.var_name ?? null;

  const moveBlockUp = (idx: number) => {
    const block = blocks[idx];
    const prev = blocks[idx - 1];
    if (!block || !prev) return;
    void applyEdit(
      { op: "move", src_start: block.start_line, src_end: block.end_line, target_after_line: prev.start_line - 1 },
      prev.start_line,
    ).then((ok) => {
      if (ok) announce("블록을 위로 이동했습니다");
    });
  };

  const moveBlockDown = (idx: number) => {
    const block = blocks[idx];
    const next = blocks[idx + 1];
    if (!block || !next) return;
    const ownerKey = owners[idx];
    if (block.kind.type === "label" && ownerKey && folded.has(ownerKey)) {
      announce("접힌 라벨을 이동하려면 먼저 펼치세요");
      return;
    }
    void applyEdit(
      { op: "move", src_start: block.start_line, src_end: block.end_line, target_after_line: next.end_line },
      next.start_line,
    ).then((ok) => {
      if (ok) announce("블록을 아래로 이동했습니다");
    });
  };

  const duplicateBlock = (idx: number) => {
    const block = blocks[idx];
    if (!block) return;
    void applyEdit(
      { op: "insert_after", after_line: block.end_line, text: block.raw_text },
      block.end_line + 1,
    ).then((ok) => {
      if (ok) announce("블록이 복제되었습니다");
    });
  };

  const deleteBlock = (idx: number) => {
    const block = blocks[idx];
    if (!block) return;
    void applyEdit(
      { op: "delete", start_line: block.start_line, end_line: block.end_line },
      Math.max(1, block.start_line - 1),
    ).then((ok) => {
      if (ok) announce("블록이 삭제되었습니다 (Ctrl+Z로 되돌리기)");
    });
  };

  const focusInspectorFor = (idx: number) => {
    selectBlock(idx);
    ensurePaneVisible("inspector");
    window.setTimeout(() => requestFocus("inspector"), 20);
  };

  const openBlockContextMenu = (idx: number, x: number, y: number, triggerEl?: HTMLElement | null) => {
    const block = blocks[idx];
    if (!block) return;
    selectBlock(idx);
    openContextMenu({
      x,
      y,
      label: `블록 L${block.start_line} 메뉴`,
      triggerEl,
      items: [
        {
          id: "blk-edit",
          label: "속성에서 편집",
          shortcut: "Enter",
          icon: "wrench",
          onSelect: () => focusInspectorFor(idx),
        },
        {
          id: "blk-code",
          label: "코드 편집기로 이동",
          icon: "page_code",
          onSelect: () => {
            selectBlock(idx);
            requestFocus("code");
          },
        },
        { type: "separator" },
        {
          id: "blk-insert-dlg",
          label: "아래에 대사 추가",
          shortcut: "Ins",
          icon: "comment",
          onSelect: () =>
            void applyEdit(
              {
                op: "insert_kind_after",
                after_line: block.end_line,
                indent: block.kind.type === "label" ? block.indent + 4 : block.indent,
                kind: { type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사", transition: null },
              },
              block.end_line + 1,
            ),
        },
        {
          id: "blk-dup",
          label: "블록 복제",
          shortcut: "Ctrl+D",
          icon: "page_copy",
          onSelect: () => duplicateBlock(idx),
        },
        { type: "separator" },
        {
          id: "blk-up",
          label: "위로 이동",
          shortcut: "Alt+↑",
          icon: "arrow_up",
          disabled: idx === 0,
          onSelect: () => moveBlockUp(idx),
        },
        {
          id: "blk-down",
          label: "아래로 이동",
          shortcut: "Alt+↓",
          icon: "arrow_down",
          disabled: idx === blocks.length - 1 || (block.kind.type === "label" && Boolean(owners[idx] && folded.has(owners[idx]!))),
          onSelect: () => moveBlockDown(idx),
        },
        { type: "separator" },
        {
          id: "blk-del",
          label: "블록 삭제",
          shortcut: "Del",
          icon: "delete",
          danger: true,
          onSelect: () => deleteBlock(idx),
        },
      ],
    });
  };

  const handleDropOnBlock = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      setDropOverIdx(null);
      return;
    }
    const src = blocks[dragIdx];
    const tgt = blocks[targetIdx];
    const srcOwner = owners[dragIdx];
    setDragIdx(null);
    setDropOverIdx(null);
    if (!src || !tgt) return;
    if (src.kind.type === "label" && srcOwner && folded.has(srcOwner)) {
      announce("접힌 라벨을 이동하려면 먼저 펼치세요");
      return;
    }
    const afterLine = dragIdx < targetIdx ? tgt.end_line : tgt.start_line - 1;
    void applyEdit(
      { op: "move", src_start: src.start_line, src_end: src.end_line, target_after_line: afterLine },
      tgt.start_line,
    );
  };

  const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e) || blocks.length === 0) return;
    const currentIdx = selectedBlockIndex ?? 0;

    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      if (e.key === "ArrowUp") moveBlockUp(currentIdx);
      else moveBlockDown(currentIdx);
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateBlock(currentIdx);
      return;
    }

    if (e.key === "Insert") {
      e.preventDefault();
      void quickInsert({ type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사", transition: null });
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteBlock(currentIdx);
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      focusInspectorFor(currentIdx);
      return;
    }

    if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
      e.preventDefault();
      const el = listRef.current?.querySelector<HTMLElement>(`[data-block-idx="${currentIdx}"]`);
      const rect = el?.getBoundingClientRect();
      openBlockContextMenu(currentIdx, rect ? rect.left + 24 : 280, rect ? rect.bottom : 240, el);
      return;
    }

    const nextIdx = computeRovingIndex(visible.indexOf(currentIdx), visible.length, e.key, {
      orientation: "vertical",
      wrap: false,
      pageSize: 10,
    });
    if (nextIdx !== null) {
      e.preventDefault();
      selectBlock(visible[nextIdx]);
      window.setTimeout(() => {
        const el = listRef.current?.querySelector<HTMLElement>(`[data-block-idx="${visible[nextIdx]}"]`);
        el?.focus();
      }, 0);
    }
  };

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        openContextMenu({
          x: e.clientX,
          y: e.clientY,
          label: "시나리오 블록 메뉴",
          items: [
            {
              id: "blks-add-dlg",
              label: "대사 블록 추가",
              shortcut: "Ins",
              icon: "comment",
              onSelect: () => void quickInsert({ type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사", transition: null }),
            },
            {
              id: "blks-add-bg",
              label: "배경 전환 추가 (scene)",
              icon: "image",
              onSelect: () => void quickInsert({ type: "scene", image_spec: firstBg, transition: "fade" }),
            },
            {
              id: "blks-add-char",
              label: "캐릭터 등장 추가 (show)",
              icon: "user",
              onSelect: () => void quickInsert({ type: "show", image_spec: firstChar, position: "center", transition: "dissolve" }),
            },
            {
              id: "blks-add-menu",
              label: "선택지 분기 추가 (menu)",
              icon: "flag_orange",
              onSelect: () =>
                void quickInsert({
                  type: "menu",
                  caption: null,
                  caption_speaker: null,
                  choices: [
                    { text: "선택지 A", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
                    { text: "선택지 B", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
                  ],
                }),
            },
            { type: "separator" },
            {
              id: "blks-undo",
              label: "실행 취소",
              shortcut: "Ctrl+Z",
              icon: "arrow_undo",
              disabled: useEditorStore.getState().undoStack.length === 0,
              onSelect: () => useEditorStore.getState().undo(),
            },
            {
              id: "blks-redo",
              label: "다시 실행",
              shortcut: "Ctrl+Y",
              icon: "arrow_redo",
              disabled: useEditorStore.getState().redoStack.length === 0,
              onSelect: () => useEditorStore.getState().redo(),
            },
            { type: "separator" },
            {
              id: "blks-code",
              label: "코드 편집기로 이동",
              icon: "page_code",
              onSelect: () => requestFocus("code"),
            },
          ],
        });
      }}
      className="flex flex-col w-full h-full min-h-0 min-w-0 bg-[var(--ui-surface)] p-0.5 gap-0.5 overflow-hidden"
    >
      {/* APG Listbox */}
      <div
        ref={listRef}
        role="listbox"
        aria-label="시나리오 블록 목록"
        onKeyDown={onListKeyDown}
        className="win98-inset flex-1 overflow-y-auto p-1 space-y-0.5"
      >
        {visible.map((idx) => {
          const block = blocks[idx];
          const speaker = block.kind.type === "dialogue" ? block.kind.speaker : null;
          const character = speaker ? projectIndex?.characters.find(c => c.var_name === speaker) : null;
          const isSelected = idx === selectedBlockIndex;
          const isTabStop = isSelected || (selectedBlockIndex === null && idx === 0);
          const isComment = block.kind.type === "raw_code" && block.kind.summary.trim().startsWith("#");
          const { label, icon, tint } = badgeFor(block.kind);
          const summary = summarizeBlock(block);
          return (
            <div
              key={`${block.start_line}-${block.end_line}-${idx}`}
              role="option"
              aria-selected={isSelected}
              tabIndex={isTabStop ? 0 : -1}
              data-kind={block.kind.type}
              data-block-idx={idx}
              data-pane-focus={isTabStop ? "" : undefined}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragEnd={() => { setDragIdx(null); setDropOverIdx(null); }}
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
              onDoubleClick={() => focusInspectorFor(idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openBlockContextMenu(idx, e.clientX, e.clientY, e.currentTarget);
              }}
              style={{ marginLeft: `${Math.min(block.indent * 3, 20)}px`, opacity: dragIdx === idx ? 0.55 : 1 }}
              className={`group px-1.5 py-1 cursor-pointer flex items-center gap-1.5 text-[11px] border rounded-sm ui-focus-inset ${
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
                className={`block-badge inline-flex items-center gap-0.5 text-[10px] font-bold shrink-0 px-1 border rounded-sm ${
                  isSelected ? "bg-white/20 text-white border-white/40" : `ui-badge ${tint}`
                }`}
              >
                <SilkIcon name={icon} size={11} />
                {block.kind.type === "label" && (() => {
                  const labelKey = owners[idx] ?? block.kind.name;
                  const isFolded = folded.has(labelKey);
                  return (
                    <button
                      type="button"
                      className="win98-plain-btn"
                      tabIndex={-1}
                      aria-label={isFolded ? "라벨 펼치기" : "라벨 접기"}
                      aria-expanded={!isFolded}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectBlock(idx);
                        setFolded((prev) => {
                          const next = new Set(prev);
                          if (next.has(labelKey)) next.delete(labelKey);
                          else next.add(labelKey);
                          return next;
                        });
                      }}
                    >
                      {isFolded ? "▸" : "▾"}
                    </button>
                  );
                })()}
                {character?.color && <i className="shrink-0 w-2 h-2 rounded-full" style={{ background: character.color }} />}
                <span className="truncate" title={character?.display_name ?? label}>{character?.display_name ?? label}</span>
              </span>
              <span className={isSelected ? "flex-1 min-w-0 break-words" : "truncate flex-1"} title={summary}>
                {block.kind.type === "menu" && isSelected
                  ? block.kind.choices.map((choice, i) => <span className="block" key={i}>↳ {choice.text}</span>)
                  : summary}
              </span>
              <span
                className={`text-[9px] font-mono shrink-0  ${
                  isSelected ? "text-white/80" : "ui-muted"
                }`}
              >
                L{block.start_line}
              </span>
              <div className="block-row-actions hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    moveBlockUp(idx);
                  }}
                  disabled={idx === 0}
                  className="win98-btn-compact !min-h-[16px] !px-0.5"
                  aria-label="위로 이동"
                  title="위로 이동 (Alt+↑)"
                >
                  <SilkIcon name="arrow_up" size={11} />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    moveBlockDown(idx);
                  }}
                  disabled={idx === blocks.length - 1 || (block.kind.type === "label" && Boolean(owners[idx] && folded.has(owners[idx]!)))}
                  className="win98-btn-compact !min-h-[16px] !px-0.5"
                  aria-label="아래로 이동"
                  title="아래로 이동 (Alt+↓)"
                >
                  <SilkIcon name="arrow_down" size={11} />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteBlock(idx);
                  }}
                  className="win98-btn-compact !min-h-[16px] !px-0.5"
                  aria-label="삭제"
                  title="삭제 (Del)"
                >
                  <SilkIcon name="delete" size={11} />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    openBlockContextMenu(idx, rect.left, rect.bottom, e.currentTarget);
                  }}
                  className="win98-btn-compact !min-h-[16px] !px-1 font-bold"
                  aria-label="블록 메뉴 열기"
                  title="블록 작업 메뉴"
                >
                  ⋯
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
