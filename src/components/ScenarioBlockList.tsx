import { Component, type ReactNode, useEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing } from "../lib/a11y";
import {
  blockInsertPosition,
  focusLineAfterDelete,
  NO_STORY_POSITION,
  planDuplicate,
} from "../lib/blockInsert";
import {
  type ArrivalSignal,
  type BlockEditSignal,
  mapLineAfterToBefore,
} from "../lib/blockMotion";
import { collectLabelNames, uniqueLabelName } from "../lib/insertPosition";
import { playArrival, playMotion } from "../lib/motion";
import { expandedBlockRange, moveResultLine } from "../lib/renpyParser";
import type { BlockKind, ScriptBlock } from "../lib/types";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";
import { MenuButton } from "./ui/MenuButton";

let lastConsumedBlockArrivalToken = 0;
let lastHandledBlockEditToken = 0;

interface PendingBlockArrival {
  token: number;
  line: number;
  file: string;
  at: number;
  tone: "default" | "subtle";
}

interface BlockListMotionHostProps {
  listRef: React.RefObject<HTMLDivElement | null>;
  activeFile: string | null;
  lastBlockEdit: BlockEditSignal | null;
  arrival: ArrivalSignal | null;
  selectedBlockIndex: number | null;
  folded: Set<string>;
  isKeyRepeatRef: React.MutableRefObject<boolean>;
  onPendingArrival: (pending: PendingBlockArrival | null) => void;
  className: string;
  role: string;
  ariaLabel: string;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onKeyUp: () => void;
  onBlur: () => void;
  children: ReactNode;
}

interface BlockSnapshot {
  tops: Map<number, number>;
  scrollTop: number;
  clientHeight: number;
  hadFocus: boolean;
}

function getMotionDataset(): string {
  return typeof document !== "undefined" ? (document.documentElement.dataset.motion ?? "on") : "on";
}

class BlockListMotionHost extends Component<BlockListMotionHostProps> {
  private lastEditAt = 0;

  private scrollSelectedIntoView(listEl: HTMLElement): HTMLElement | null {
    if (this.props.selectedBlockIndex === null) return null;
    const selectedEl = listEl.querySelector<HTMLElement>(`[data-block-idx="${this.props.selectedBlockIndex}"]`);
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: "nearest" });
    }
    return selectedEl;
  }

  componentDidMount() {
    const listEl = this.props.listRef.current;
    if (listEl) this.scrollSelectedIntoView(listEl);
  }

  getSnapshotBeforeUpdate(prevProps: BlockListMotionHostProps): BlockSnapshot | null {
    const nextEdit = this.props.lastBlockEdit;
    const prevEdit = prevProps.lastBlockEdit;
    if (!nextEdit || nextEdit.token === prevEdit?.token) return null;
    if (nextEdit.token <= lastHandledBlockEditToken || Date.now() - nextEdit.at > 3000) return null;
    if (!this.props.activeFile || nextEdit.file !== this.props.activeFile) return null;
    const listEl = this.props.listRef.current;
    if (!listEl) return null;
    const tops = new Map<number, number>();
    const scrollTop = listEl.scrollTop;
    const clientHeight = listEl.clientHeight;
    const listOffsetTop = listEl.offsetTop;
    const hadFocus = Boolean(document.activeElement && listEl.contains(document.activeElement));
    const rows = listEl.querySelectorAll<HTMLElement>("[data-block-idx][data-start-line]");
    for (const row of rows) {
      const relTop = row.offsetTop - listOffsetTop;
      const relBottom = relTop + row.offsetHeight;
      if (relBottom < scrollTop - 240 || relTop > scrollTop + clientHeight + 240) continue;
      const startLine = Number(row.dataset.startLine);
      if (Number.isFinite(startLine)) tops.set(startLine, relTop);
    }
    return { tops, scrollTop, clientHeight, hadFocus };
  }

  componentDidUpdate(prevProps: BlockListMotionHostProps, _prevState: unknown, snapshot: BlockSnapshot | null) {
    const listEl = this.props.listRef.current;
    if (!listEl) return;

    // 1. Scroll selected row and restore focus BEFORE measuring or starting any FLIP transforms.
    if (
      snapshot !== null ||
      prevProps.selectedBlockIndex !== this.props.selectedBlockIndex ||
      prevProps.folded !== this.props.folded
    ) {
      const selectedEl = this.scrollSelectedIntoView(listEl);
      if (selectedEl && snapshot?.hadFocus && (!document.activeElement || !listEl.contains(document.activeElement))) {
        selectedEl.focus({ preventScroll: true });
      }
    }

    const edit = this.props.lastBlockEdit;
    if (!edit || edit.token <= lastHandledBlockEditToken || edit.file !== this.props.activeFile) return;
    lastHandledBlockEditToken = edit.token;

    const arr = this.props.arrival;
    if (Date.now() - edit.at > 3000) {
      if (arr && arr.source === "edit" && arr.token > lastConsumedBlockArrivalToken) {
        lastConsumedBlockArrivalToken = arr.token;
        this.props.onPendingArrival(null);
      }
      return;
    }

    const burst = edit.at - this.lastEditAt < 160;
    this.lastEditAt = edit.at;

    const motionLevel = getMotionDataset();
    const allowFlip = !burst && !this.props.isKeyRepeatRef.current && motionLevel !== "reduced" && motionLevel !== "off";

    let movedRowFlipped = false;

    if (snapshot && allowFlip) {
      const newScrollTop = listEl.scrollTop;
      const clientHeight = listEl.clientHeight;
      const listOffsetTop = listEl.offsetTop;
      const rows = listEl.querySelectorAll<HTMLElement>("[data-block-idx][data-start-line]");
      const moves: Array<{ row: HTMLElement; deltaY: number; isMovedRow: boolean }> = [];
      for (const row of rows) {
        const relTop = row.offsetTop - listOffsetTop;
        const relBottom = relTop + row.offsetHeight;
        if (relBottom < newScrollTop || relTop > newScrollTop + clientHeight) continue;
        const newStart = Number(row.dataset.startLine);
        if (!Number.isFinite(newStart)) continue;
        const oldStart = mapLineAfterToBefore(newStart, edit);
        if (oldStart === null) continue;
        const oldTop = snapshot.tops.get(oldStart);
        if (oldTop === undefined) continue;
        const deltaY = (oldTop - snapshot.scrollTop) - (relTop - newScrollTop);
        if (Math.abs(deltaY) < 1) continue;
        const isMovedRow = Boolean(edit.moved && newStart >= edit.moved.toStart && newStart <= edit.moved.toEnd);
        moves.push({ row, deltaY, isMovedRow });
      }

      const hasLargeShift = moves.some((m) => !m.isMovedRow && Math.abs(m.deltaY) > 120);
      if (!hasLargeShift) {
        let animated = 0;
        for (const m of moves) {
          if (animated >= 60) break;
          if (m.isMovedRow && Math.abs(m.deltaY) > 120) continue;
          playMotion(
            m.row,
            [{ transform: `translateY(${m.deltaY}px)` }, { transform: "translateY(0)" }],
            "enter",
          );
          if (m.isMovedRow) movedRowFlipped = true;
          animated += 1;
        }
      }
    }

    if (
      arr &&
      arr.source === "edit" &&
      arr.file === this.props.activeFile &&
      arr.token > lastConsumedBlockArrivalToken
    ) {
      if (Date.now() - arr.at > 3000) {
        lastConsumedBlockArrivalToken = arr.token;
        this.props.onPendingArrival(null);
        return;
      }
      if (edit.op === "move" && movedRowFlipped) {
        lastConsumedBlockArrivalToken = arr.token;
        this.props.onPendingArrival(null);
        return;
      }
      const row = findBlockRowForLine(listEl, arr.from);
      if (row) {
        lastConsumedBlockArrivalToken = arr.token;
        this.props.onPendingArrival(null);
        playArrival(row, arr.tone);
      } else {
        this.props.onPendingArrival({
          token: arr.token,
          line: arr.from,
          file: arr.file,
          at: arr.at,
          tone: arr.tone,
        });
      }
    }
  }

  render() {
    return (
      <div
        ref={this.props.listRef}
        role={this.props.role}
        aria-label={this.props.ariaLabel}
        onKeyDown={this.props.onKeyDown}
        onKeyUp={this.props.onKeyUp}
        onBlur={this.props.onBlur}
        className={this.props.className}
      >
        {this.props.children}
      </div>
    );
  }
}

function findBlockRowForLine(listEl: HTMLElement, line: number): HTMLElement | null {
  const rows = listEl.querySelectorAll<HTMLElement>("[data-block-idx][data-start-line][data-end-line]");
  for (const row of rows) {
    const s = Number(row.dataset.startLine);
    const e = Number(row.dataset.endLine);
    if (line >= s && line <= e) return row;
  }
  return null;
}

function currentLabelNames(): Set<string> {
  const { allScriptContents, activeFile, content } = useEditorStore.getState();
  return collectLabelNames(activeFile ? { ...allScriptContents, [activeFile]: content } : allScriptContents);
}

/** 지정한 블록(기본은 선택한 블록, 없으면 커서 줄) 아래에 장면 이벤트를 넣는다. */
async function insertStoryBlock(kind: BlockKind, target?: ScriptBlock): Promise<boolean> {
  const { content, blocks, selectedBlockIndex, cursorLine, applyEdit, setStatus } = useEditorStore.getState();
  const block = target ?? (selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined);
  const pos = blockInsertPosition(content, block, cursorLine);
  if (!pos) {
    setStatus(NO_STORY_POSITION);
    useUiOverlayStore.getState().announce(NO_STORY_POSITION);
    return false;
  }
  const ok = await applyEdit(
    { op: "insert_kind_after", after_line: pos.afterLine, indent: pos.indent, kind },
    pos.afterLine + 1,
  );
  if (ok && pos.note) setStatus(pos.note);
  return ok;
}

export function BlockInsertMenuButton() {
  const projectIndex = useEditorStore((s) => s.projectIndex);
  const applyEdit = useEditorStore((s) => s.applyEdit);
  const announce = useUiOverlayStore((s) => s.announce);

  const firstBg = projectIndex?.images.find((i) => !i.is_gui && i.tag === "bg")?.spec ?? "bg lecturehall";
  const firstChar = projectIndex?.images.find((i) => !i.is_gui && i.tag !== "bg")?.spec ?? "sylvie green normal";
  const firstSpeaker = projectIndex?.characters[0]?.var_name ?? null;
  const firstMusic = projectIndex?.audio[0]?.rel_path ?? "illurock.opus";

  const quickInsert = async (kind: BlockKind) => {
    if (await insertStoryBlock(kind)) announce("새 이벤트가 추가되었습니다");
  };

  const insertLabel = async () => {
    const { blocks, selectedBlockIndex, cursorLine } = useEditorStore.getState();
    const after = (selectedBlockIndex !== null ? blocks[selectedBlockIndex]?.end_line : undefined) ?? cursorLine;
    const name = uniqueLabelName("new_scene", currentLabelNames());
    const ok = await applyEdit(
      { op: "insert_kind_after", after_line: after, indent: 0, kind: { type: "label", name } },
      after + 1,
    );
    if (ok) announce(`새 라벨 ${name}이(가) 추가되었습니다`);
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
      onSelect: () => void insertLabel(),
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
  const {
    activeFile,
    blocks,
    selectedBlockIndex,
    projectIndex,
    lastBlockEdit,
    arrival,
    selectBlock,
    applyEdit,
    setStatus,
  } = useEditorStore();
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
  const isKeyRepeatRef = useRef(false);
  const pendingArrivalRef = useRef<PendingBlockArrival | null>(null);

  useEffect(() => {
    if (arrival !== null) return;
    pendingArrivalRef.current = null;
    const listEl = listRef.current;
    if (!listEl) return;
    for (const el of listEl.querySelectorAll<HTMLElement>("[data-arrive]")) {
      delete el.dataset.arrive;
    }
  }, [arrival]);

  useEffect(() => {
    if (!arrival || arrival.source !== "jump" || arrival.file !== activeFile) return;
    if (arrival.token <= lastConsumedBlockArrivalToken) return;
    if (Date.now() - arrival.at > 3000) {
      lastConsumedBlockArrivalToken = arrival.token;
      return;
    }
    const listEl = listRef.current;
    if (!listEl) return;
    const row = findBlockRowForLine(listEl, arrival.from);
    if (row) {
      lastConsumedBlockArrivalToken = arrival.token;
      pendingArrivalRef.current = null;
      playArrival(row, arrival.tone);
    } else {
      pendingArrivalRef.current = {
        token: arrival.token,
        line: arrival.from,
        file: arrival.file,
        at: arrival.at,
        tone: arrival.tone,
      };
    }
  }, [arrival, activeFile, blocks, folded]);

  useEffect(() => {
    const pending = pendingArrivalRef.current;
    if (!pending) return;
    if (pending.file !== activeFile || Date.now() - pending.at > 3000 || pending.token <= lastConsumedBlockArrivalToken) {
      pendingArrivalRef.current = null;
      return;
    }
    const listEl = listRef.current;
    if (!listEl) return;
    const row = findBlockRowForLine(listEl, pending.line);
    if (row) {
      lastConsumedBlockArrivalToken = pending.token;
      pendingArrivalRef.current = null;
      playArrival(row, pending.tone);
    }
  }, [folded, blocks, activeFile]);

  useEffect(() => {
    if (focusRequest?.target !== "blocks") return;
    const targetIdx = useEditorStore.getState().selectedBlockIndex ?? 0;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-block-idx="${targetIdx}"]`);
    el?.focus();
    useUiOverlayStore.getState().clearFocusRequest();
  }, [focusRequest]);

  const quickInsert = async (kind: BlockKind) => {
    if (await insertStoryBlock(kind)) announce("새 블록이 삽입되었습니다");
  };

  const firstBg = projectIndex?.images.find((i) => !i.is_gui && i.tag === "bg")?.spec ?? "bg lecturehall";
  const firstChar = projectIndex?.images.find((i) => !i.is_gui && i.tag !== "bg")?.spec ?? "sylvie green normal";
  const firstSpeaker = projectIndex?.characters[0]?.var_name ?? null;

  const notify = (message: string) => {
    setStatus(message);
    announce(message);
  };

  const isFoldedAt = (idx: number) => Boolean(owners[idx] && folded.has(owners[idx]!));
  const isFoldedLabel = (idx: number) => blocks[idx]?.kind.type === "label" && isFoldedAt(idx);

  /** insertIdx 번째 블록 앞으로 옮긴다. 화면에 안 보이는 줄의 소속 라벨이 바뀌는 이동은 막는다. */
  const moveBlock = (idx: number, insertIdx: number, afterLine: number, done: string) => {
    const block = blocks[idx];
    if (!block) return;
    if (isFoldedLabel(idx)) {
      notify("접힌 라벨을 이동하려면 먼저 펼치세요");
      return;
    }
    if (block.kind.type === "label" && insertIdx > 0 && isFoldedAt(insertIdx - 1) && blocks[insertIdx] && blocks[insertIdx].kind.type !== "label") {
      notify("접힌 라벨 안으로는 라벨을 옮길 수 없습니다. 먼저 펼치세요");
      return;
    }
    try {
      const landed = moveResultLine(useEditorStore.getState().content, block.start_line, block.end_line, afterLine);
      if (landed === block.start_line) {
        notify("이 블록은 그 위치로 옮길 수 없습니다");
        return;
      }
    } catch {
      // 옮길 수 없는 이유는 applyEdit가 알린다.
    }
    void applyEdit({
      op: "move",
      src_start: block.start_line,
      src_end: block.end_line,
      target_after_line: afterLine,
    }).then((ok) => {
      if (ok) announce(done);
    });
  };

  const moveBlockUp = (idx: number) => {
    const prev = blocks[idx - 1];
    if (prev) moveBlock(idx, idx - 1, prev.start_line - 1, "블록을 위로 이동했습니다");
  };

  const moveBlockDown = (idx: number) => {
    const next = blocks[idx + 1];
    if (next) moveBlock(idx, idx + 2, next.end_line, "블록을 아래로 이동했습니다");
  };

  const duplicateBlock = (idx: number) => {
    const block = blocks[idx];
    if (!block) return;
    const plan = planDuplicate(useEditorStore.getState().content, block, currentLabelNames());
    if (!plan) {
      notify("elif/else는 짝이 되는 if 없이 복제할 수 없습니다");
      return;
    }
    void applyEdit({ op: "insert_after", after_line: plan.afterLine, text: plan.text }, plan.focusLine).then((ok) => {
      if (ok) announce("블록이 복제되었습니다");
    });
  };

  const deleteBlock = (idx: number) => {
    const block = blocks[idx];
    if (!block) return;
    if (isFoldedLabel(idx)) {
      notify("접힌 라벨을 삭제하려면 먼저 펼치세요");
      return;
    }
    const { content } = useEditorStore.getState();
    const [start, end] = expandedBlockRange(content, block.start_line, block.end_line);
    void applyEdit(
      { op: "delete", start_line: start, end_line: end },
      focusLineAfterDelete(content, start, end, idx),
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
            void insertStoryBlock(
              { type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사", transition: null },
              block,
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
          disabled: idx === 0 || isFoldedLabel(idx),
          onSelect: () => moveBlockUp(idx),
        },
        {
          id: "blk-down",
          label: "아래로 이동",
          shortcut: "Alt+↓",
          icon: "arrow_down",
          disabled: idx === blocks.length - 1 || isFoldedLabel(idx),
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
    setDragIdx(null);
    setDropOverIdx(null);
    if (!src || !tgt) return;
    if (dragIdx < targetIdx) moveBlock(dragIdx, targetIdx + 1, tgt.end_line, "블록을 아래로 이동했습니다");
    else moveBlock(dragIdx, targetIdx, tgt.start_line - 1, "블록을 위로 이동했습니다");
  };

  const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    isKeyRepeatRef.current = e.repeat;
    if (isImeComposing(e) || blocks.length === 0) return;
    const currentIdx = selectedBlockIndex ?? 0;
    // 선택이 없을 때 첫 블록을 지우거나 옮기지 않는다.
    const hasSelection = selectedBlockIndex !== null;

    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      if (!hasSelection) return;
      if (e.key === "ArrowUp") moveBlockUp(currentIdx);
      else moveBlockDown(currentIdx);
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      if (hasSelection) duplicateBlock(currentIdx);
      return;
    }

    if (e.key === "Insert") {
      e.preventDefault();
      void quickInsert({ type: "dialogue", speaker: firstSpeaker, attrs: [], text: "새 대사", transition: null });
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (hasSelection) deleteBlock(currentIdx);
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
      <BlockListMotionHost
        listRef={listRef}
        activeFile={activeFile}
        lastBlockEdit={lastBlockEdit}
        arrival={arrival}
        selectedBlockIndex={selectedBlockIndex}
        folded={folded}
        isKeyRepeatRef={isKeyRepeatRef}
        onPendingArrival={(p) => {
          pendingArrivalRef.current = p;
        }}
        role="listbox"
        ariaLabel="시나리오 블록 목록"
        onKeyDown={onListKeyDown}
        onKeyUp={() => {
          isKeyRepeatRef.current = false;
        }}
        onBlur={() => {
          isKeyRepeatRef.current = false;
        }}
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
          const dropEdge =
            dropOverIdx === idx && dragIdx !== null && dragIdx !== idx
              ? dragIdx < idx
                ? "bottom"
                : "top"
              : undefined;
          return (
            <div
              key={`${block.start_line}-${block.end_line}-${idx}`}
              role="option"
              aria-selected={isSelected}
              tabIndex={isTabStop ? 0 : -1}
              data-kind={block.kind.type}
              data-block-idx={idx}
              data-start-line={block.start_line}
              data-end-line={block.end_line}
              data-drop-edge={dropEdge}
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
              onClick={() => {
                isKeyRepeatRef.current = false;
                selectBlock(idx);
              }}
              onDoubleClick={() => focusInspectorFor(idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openBlockContextMenu(idx, e.clientX, e.clientY, e.currentTarget);
              }}
              style={{ marginLeft: `${Math.min(block.indent * 3, 20)}px`, opacity: dragIdx === idx ? 0.55 : 1 }}
              className={`group px-1.5 py-1 cursor-pointer flex items-center gap-1.5 text-[11px] border rounded-sm ui-focus-inset ${
                dropEdge
                  ? "bg-[var(--ui-hover-bg)]"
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
                className={`text-[10.5px] font-mono shrink-0 ${
                  isSelected ? "text-inherit opacity-95" : "ui-muted"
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
                  disabled={idx === 0 || isFoldedLabel(idx)}
                  className="win98-btn-compact"
                  aria-label="위로 이동"
                  title="위로 이동 (Alt+↑)"
                >
                  <SilkIcon name="arrow_up" size={12} />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    moveBlockDown(idx);
                  }}
                  disabled={idx === blocks.length - 1 || isFoldedLabel(idx)}
                  className="win98-btn-compact"
                  aria-label="아래로 이동"
                  title="아래로 이동 (Alt+↓)"
                >
                  <SilkIcon name="arrow_down" size={12} />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteBlock(idx);
                  }}
                  className="win98-btn-compact"
                  aria-label="삭제"
                  title="삭제 (Del)"
                >
                  <SilkIcon name="delete" size={12} />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    openBlockContextMenu(idx, rect.left, rect.bottom, e.currentTarget);
                  }}
                  className="win98-btn-compact font-bold"
                  aria-label="블록 메뉴 열기"
                  title="블록 작업 메뉴"
                >
                  ⋯
                </button>
              </div>
            </div>
          );
        })}
      </BlockListMotionHost>
    </div>
  );
}
