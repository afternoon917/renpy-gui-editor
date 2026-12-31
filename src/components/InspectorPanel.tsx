import { useDraftGuard } from "./useDraftGuard";
import { useEffect, useMemo, useRef, useState } from "react";
import { isImeComposing, isTextInputElement } from "../lib/a11y";
import { blockKindError } from "../lib/blockInsert";
import { listCandidateImageTags } from "../lib/characterProfile";
import type { BlockKind, MenuChoice } from "../lib/types";
import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";
import { SectionCard } from "./ui/SectionCard";

const TRANSITIONS = ["", "dissolve", "fade", "vpunch", "hpunch", "Pixellate(1.0, 5)"];
const POSITIONS = ["", "left", "center", "right", "truecenter"];

/** 목록에 없는 현재 값도 그대로 보이게 하는 option */
function UnlistedOption({ value, listed }: { value: string | null; listed: string[] }) {
  return value && !listed.includes(value) ? <option value={value}>{value}</option> : null;
}

export function InspectorPanel() {
  const {
    blocks,
    selectedBlockIndex,
    projectIndex,
    encodingWarning,
    applyEdit,
    selectBlock,
    setSidebarTab,
    setSelectedCharacterVar,
  } = useEditorStore();
  const isReadOnly = Boolean(encodingWarning);
  const focusRequest = useUiOverlayStore((s) => s.focusRequest);
  const requestFocus = useUiOverlayStore((s) => s.requestFocus);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const announce = useUiOverlayStore((s) => s.announce);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const block = selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined;

  const [rawDraft, setRawDraft] = useState("");
  const [textDraft, setTextDraft] = useState("");
  const [speakerDraft, setSpeakerDraft] = useState("");
  const [attrsDraft, setAttrsDraft] = useState("");
  const [transDraft, setTransDraft] = useState("");
  const [specDraft, setSpecDraft] = useState("");
  const [posDraft, setPosDraft] = useState("");
  const [targetDraft, setTargetDraft] = useState("");
  const [charNameDraft, setCharNameDraft] = useState("");
  const [charColorDraft, setCharColorDraft] = useState("#ffffff");
  const [charImgTagDraft, setCharImgTagDraft] = useState("");
  const [audioAction, setAudioAction] = useState("play");
  const [audioChannel, setAudioChannel] = useState("music");
  const [audioFile, setAudioFile] = useState("");
  const [audioFadein, setAudioFadein] = useState("");
  const [menuChoices, setMenuChoices] = useState<MenuChoice[]>([]);
  const [rawOpen, setRawOpen] = useState(false);

  const [editing, setEditing] = useState<"raw" | "form" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [askedLine, setAskedLine] = useState<number>(block?.start_line ?? 1);
  const latestStartLineRef = useRef<number>(block?.start_line ?? 1);
  latestStartLineRef.current = block?.start_line ?? 1;
  const guard = useDraftGuard(panelRef, Boolean(editing) && !isReadOnly, () => {
    setAskedLine(latestStartLineRef.current);
  });
  const setInspectorDirty = useUiOverlayStore((s) => s.setInspectorDirty);
  const clearFocusRequest = useUiOverlayStore((s) => s.clearFocusRequest);

  useEffect(() => {
    setInspectorDirty(editing !== null && !isReadOnly);
    return () => setInspectorDirty(false);
  }, [editing, isReadOnly, setInspectorDirty]);

  const candidateImageTags = useMemo(
    () => listCandidateImageTags(projectIndex?.images ?? []),
    [projectIndex?.images],
  );

  const resetDrafts = () => {
    setEditing(null);
    setError("");
    if (!block) return;
    setRawDraft(block.raw_text);
    const k = block.kind;
    if (k.type === "dialogue") {
      setSpeakerDraft(k.speaker ?? "");
      setAttrsDraft(k.attrs.join(" "));
      setTextDraft(k.text);
      setTransDraft(k.transition ?? "");
    } else if (k.type === "define_character") {
      setCharNameDraft(k.display_name);
      setCharColorDraft(k.color ?? "");
      setCharImgTagDraft(k.image_tag ?? "");
    } else if (k.type === "scene") {
      setSpecDraft(k.image_spec);
      setTransDraft(k.transition ?? "");
    } else if (k.type === "show") {
      setSpecDraft(k.image_spec);
      setPosDraft(k.position ?? "");
      setTransDraft(k.transition ?? "");
    } else if (k.type === "hide") {
      setSpecDraft(k.tag);
      setTransDraft(k.transition ?? "");
    } else if (k.type === "transition") {
      setTransDraft(k.effect);
    } else if (k.type === "label") {
      setTargetDraft(k.name);
    } else if (k.type === "jump" || k.type === "call") {
      setTargetDraft(k.target);
    } else if (k.type === "audio") {
      setAudioAction(k.action);
      setAudioChannel(k.channel);
      setAudioFile(k.file ?? "");
      setAudioFadein(k.fadein ?? "");
    } else if (k.type === "menu") {
      setMenuChoices(k.choices.map((c) => ({ ...c })));
    }
  };

  useEffect(() => {
    resetDrafts();
    if (!block) return;
    const rawPrimary = ["raw_code", "define_image", "return"].includes(block.kind.type);
    setRawOpen(rawPrimary);
  }, [block?.start_line, block?.end_line, block?.raw_text]);

  useEffect(() => {
    if (focusRequest?.target !== "inspector") return;
    const primary = panelRef.current?.querySelector<HTMLElement>('[data-inspector-primary="1"]');
    primary?.focus();
    clearFocusRequest();
  }, [focusRequest, clearFocusRequest]);

  if (!block) {
    return (
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          openContextMenu({
            x: e.clientX,
            y: e.clientY,
            label: "속성 메뉴",
            items: [
              { id: "insp-code", label: "코드 편집기로 이동", icon: "page_code", onSelect: () => requestFocus("code") },
              { id: "insp-blocks", label: "시나리오 블록으로 이동", icon: "application_view_list", onSelect: () => requestFocus("blocks") },
            ],
          });
        }}
        className="w-full h-full bg-[var(--ui-surface)] p-2 flex flex-col items-center justify-center text-center text-[11px] ui-muted"
      >
        <SilkIcon name="wrench" size={16} className="mb-1.5" />
        <p>블록 또는 코드 줄을 선택하면</p>
        <p>속성을 편집할 수 있습니다.</p>
      </div>
    );
  }

  const commitKind = (kind: BlockKind) => {
    return applyEdit(
      { op: "replace_kind", start_line: block.start_line, end_line: block.end_line, indent: block.indent, kind },
      block.start_line,
      { arrivalTone: "subtle" },
    );
  };

  const commitRaw = () => {
    return applyEdit(
      { op: "replace", start_line: block.start_line, end_line: block.end_line, replacement: rawDraft },
      block.start_line,
      { arrivalTone: "subtle" },
    );
  };

  const k = block.kind;

  const nameError =
    editing !== "form" || !targetDraft.trim() ? null
    : k.type === "label" ? blockKindError({ type: "label", name: targetDraft })
    : k.type === "jump" || k.type === "call" ? blockKindError({ type: k.type, target: targetDraft })
    : null;
  const choiceError = (ch: MenuChoice) =>
    editing === "form" && ch.jump_target?.trim() ? blockKindError({ type: "jump", target: ch.jump_target }) : null;

  const commitStructured = () => {
    if (k.type === "dialogue") {
      return commitKind({
        type: "dialogue",
        speaker: speakerDraft || null,
        attrs: attrsDraft.split(/\s+/).filter(Boolean),
        text: textDraft,
        transition: transDraft || null,
      });
    } else if (k.type === "define_character") {
      return commitKind({
        type: "define_character",
        var_name: k.var_name,
        display_name: charNameDraft.trim() || k.display_name,
        color: charColorDraft.trim() || null,
        image_tag: charImgTagDraft.trim() || null,
      });
    } else if (k.type === "scene") {
      return commitKind({ type: "scene", image_spec: specDraft, transition: transDraft || null });
    } else if (k.type === "show") {
      return commitKind({ type: "show", image_spec: specDraft, position: posDraft || null, transition: transDraft || null });
    } else if (k.type === "hide") {
      return commitKind({ type: "hide", tag: specDraft, transition: transDraft || null });
    } else if (k.type === "transition") {
      return commitKind({ type: "transition", effect: transDraft || "dissolve" });
    } else if (k.type === "audio") {
      return commitKind({
        type: "audio",
        action: audioAction,
        channel: audioChannel,
        file: audioAction === "stop" ? null : audioFile,
        fadein: audioFadein || null,
        fadeout: k.fadeout,
        loop_audio: k.loop_audio,
      });
    } else if (k.type === "label") {
      return commitKind({ type: "label", name: targetDraft });
    } else if (k.type === "jump") {
      return commitKind({ type: "jump", target: targetDraft });
    } else if (k.type === "call") {
      return commitKind({ type: "call", target: targetDraft });
    } else if (k.type === "menu") {
      return commitKind({ type: "menu", caption: k.caption, caption_speaker: k.caption_speaker ?? null, choices: menuChoices });
    } else {
      return commitRaw();
    }
  };

  const applyDraft = async () => {
    if (!editing || busy) return;
    if (editing === "form") {
      const required = k.type === "label" || k.type === "jump" || k.type === "call" ? targetDraft
        : k.type === "scene" || k.type === "show" || k.type === "hide" ? specDraft
        : k.type === "audio" && audioAction !== "stop" ? audioFile : null;
      if (required !== null && !required.trim()) {
        guard.finish(false);
        setError("대상 이름을 입력하세요.");
        return;
      }
      const invalid = k.type === "menu" ? blockKindError({ ...k, choices: menuChoices }) : nameError;
      if (invalid) {
        guard.finish(false);
        setError(invalid);
        return;
      }
    }
    setBusy(true);
    const ok = await (editing === "raw" ? commitRaw() : commitStructured());
    setBusy(false);
    if (!ok) {
      guard.finish(false);
      const status = useEditorStore.getState().statusMessage ?? "";
      setError(
        status.startsWith("수정 실패: ")
          ? `적용하지 못했습니다. ${status.slice("수정 실패: ".length).replace(/^Error: /, "")}`
          : "적용하지 못했습니다. 입력 내용과 실행 콘솔을 확인하세요.",
      );
      return;
    }
    setEditing(null);
    setError("");
    const willSave = guard.isPendingSave();
    if (!willSave) {
      announce("스크립트에 적용했습니다. Ctrl+S로 저장하세요.");
    }
    guard.finish(true);
  };

  const stepBlock = (delta: -1 | 1) => {
    const idx = selectedBlockIndex ?? 0;
    const next = Math.max(0, Math.min(blocks.length - 1, idx + delta));
    if (next !== idx) {
      if (editing) return guard.ask(() => selectBlock(next));
      selectBlock(next);
      window.setTimeout(() => {
        panelRef.current?.querySelector<HTMLElement>('[data-inspector-primary="1"]')?.focus();
      }, 20);
    }
  };

  const onPanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      void applyDraft();
      return;
    }
    if (e.altKey && (e.key === "PageUp" || e.key === "PageDown")) {
      e.preventDefault();
      stepBlock(e.key === "PageUp" ? -1 : 1);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (editing !== null) {
        resetDrafts();
        announce("변경 사항을 되돌렸습니다");
      }
      requestFocus("blocks");
    }
  };

  const onPanelContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isTextInputElement(e.target)) return; // Let global text-edit menu handle inputs/textareas
    e.preventDefault();
    const curIdx = selectedBlockIndex ?? 0;
    openContextMenu({
      x: e.clientX,
      y: e.clientY,
      label: "속성 메뉴",
      items: [
        {
          id: "insp-apply",
          label: "변경사항 적용",
          shortcut: "Ctrl+Enter",
          icon: "accept",
          disabled: !editing || busy,
          onSelect: () => void applyDraft(),
        },
        {
          id: "insp-reset",
          label: "변경사항 되돌리기",
          shortcut: "Esc",
          icon: "arrow_undo",
          disabled: !editing || busy,
          onSelect: () => {
            resetDrafts();
            announce("변경 사항을 되돌렸습니다");
          },
        },
        { type: "separator" },
        {
          id: "insp-prev",
          label: "이전 블록 편집",
          shortcut: "Alt+PgUp",
          icon: "arrow_up",
          disabled: curIdx <= 0,
          onSelect: () => stepBlock(-1),
        },
        {
          id: "insp-next",
          label: "다음 블록 편집",
          shortcut: "Alt+PgDn",
          icon: "arrow_down",
          disabled: curIdx >= blocks.length - 1,
          onSelect: () => stepBlock(1),
        },
        { type: "separator" },
        {
          id: "insp-raw",
          label: rawOpen ? "원본 코드 편집 접기" : "원본 코드 편집 펼치기",
          icon: "page_code",
          disabled: Boolean(editing) || busy,
          onSelect: () => setRawOpen((v) => !v),
        },
        {
          id: "insp-code",
          label: "코드 편집기로 이동",
          icon: "bullet_go",
          onSelect: () => {
            if (editing) guard.ask(() => requestFocus("code"));
            else requestFocus("code");
          },
        },
      ],
    });
  };

  const allLabels = (projectIndex?.scripts ?? [])
    .filter((s) => !s.rel_path.startsWith("tl/"))
    .flatMap((s) => s.labels.map((l) => l.name));
  const uniqueLabels = Array.from(new Set(allLabels));
  const imageSpecs = (projectIndex?.images ?? []).filter((i) => !i.is_gui).map((i) => i.spec);
  const audioFiles = (projectIndex?.audio ?? []).map((a) => a.rel_path);

  return (
    <div
      ref={panelRef}
      onChangeCapture={(e) => {
        if (isReadOnly) return;
        setEditing((e.target as HTMLElement).id === "inspector-raw-textarea" ? "raw" : "form");
        setError("");
      }}
      onKeyDown={onPanelKeyDown}
      onContextMenu={onPanelContextMenu}
      className="w-full h-full min-h-0 min-w-0 bg-[var(--ui-canvas-bg)] flex flex-col p-1.5 overflow-hidden"
    >
      {encodingWarning && (
        <div
          role="alert"
          className="mb-1.5 px-2 py-1.5 rounded border border-[var(--ui-warning)] bg-[var(--ui-status-warn-bg)] text-[var(--ui-status-warn-fg)] text-[10.5px] leading-snug shrink-0"
        >
          <strong>읽기 전용:</strong> 비-UTF-8 인코딩이 감지되어 편집·저장이 잠겼습니다.
        </div>
      )}
      <div className="flex-1 overflow-y-auto p-0.5 space-y-2.5 text-[11px]">
        {k.type === "dialogue" && (
          <SectionCard asFieldset disabled={isReadOnly || busy || editing === "raw"} title="대사 편집" icon="comment" bodyClassName="space-y-2">
            <label className="block space-y-0.5">
              <span>화자</span>
              <select value={speakerDraft} onChange={(e) => setSpeakerDraft(e.target.value)} className="w-full h-[24px]">
                <option value="">(나레이션)</option>
                <UnlistedOption value={k.speaker} listed={(projectIndex?.characters ?? []).map((c) => c.var_name)} />
                {(projectIndex?.characters ?? []).map((c) => (
                  <option key={`${c.file}:${c.var_name}:${c.line}`} value={c.var_name}>
                    {c.display_name} ({c.var_name})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-0.5">
              <span>표정 속성 (선택)</span>
              <input value={attrsDraft} onChange={(e) => setAttrsDraft(e.target.value)} placeholder="예: smile, surprised" className="w-full h-[24px] px-1.5" />
            </label>
            <label className="block space-y-0.5">
              <span>대사 내용</span>
              <textarea
                data-inspector-primary="1"
                data-pane-focus
                rows={4}
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                className="w-full p-1.5 leading-relaxed"
              />
            </label>
            <label className="block space-y-0.5">
              <span>전환 효과 (with)</span>
              <select value={transDraft} onChange={(e) => setTransDraft(e.target.value)} className="w-full h-[24px]">
                {TRANSITIONS.map((t) => (
                  <option key={t} value={t}>{t || "(없음)"}</option>
                ))}
                <UnlistedOption value={k.transition} listed={TRANSITIONS} />
              </select>
            </label>
          </SectionCard>
        )}

        {k.type === "define_character" && (
          <SectionCard asFieldset disabled={isReadOnly || busy || editing === "raw"} title={`캐릭터 정의 (${k.var_name})`} icon="user" bodyClassName="space-y-2">
            <label className="block space-y-0.5">
              <span>표시 이름</span>
              <input
                data-inspector-primary="1"
                data-pane-focus
                type="text"
                value={charNameDraft}
                onChange={(e) => setCharNameDraft(e.target.value)}
                className="w-full h-[24px] px-1.5"
              />
            </label>
            <div className="flex items-end gap-1.5">
              <label className="space-y-0.5 shrink-0">
                <span className="block">화자 색상</span>
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(charColorDraft) ? charColorDraft : "#ffffff"}
                  onChange={(e) => setCharColorDraft(e.target.value)}
                  className="w-8 h-[24px]"
                  aria-label="화자 색상 선택"
                />
              </label>
              <input
                type="text"
                value={charColorDraft}
                onChange={(e) => setCharColorDraft(e.target.value)}
                placeholder="#ffffff (미지정/변수 유지)"
                className="flex-1 min-w-0 h-[24px] px-1.5 font-mono"
              />
            </div>
            <label className="block space-y-0.5">
              <span>이미지 태그 (image=)</span>
              <input
                type="text"
                list="insp-char-img-tags"
                value={charImgTagDraft}
                onChange={(e) => setCharImgTagDraft(e.target.value)}
                placeholder="예: sylvie"
                className="w-full h-[24px] px-1.5 font-mono"
              />
              <datalist id="insp-char-img-tags">
                {candidateImageTags.map((tag) => (<option key={tag} value={tag} />))}
              </datalist>
            </label>
            <button
              type="button"
              className="win98-btn-compact w-full"
              onClick={() => {
                const go = () => {
                  setSidebarTab("characters");
                  setSelectedCharacterVar(k.var_name);
                };
                if (editing) guard.ask(go);
                else go();
              }}
            >
              <SilkIcon name="person_search" size={12} /> 탐색기 캐릭터 뷰어에서 스프라이트 보기
            </button>
          </SectionCard>
        )}

        {(k.type === "scene" || k.type === "show" || k.type === "hide") && (
          <SectionCard
            asFieldset
            disabled={isReadOnly || busy || editing === "raw"}
            title={k.type === "scene" ? "배경 연출" : k.type === "show" ? "캐릭터 표시" : "캐릭터 퇴장"}
            icon={k.type === "scene" ? "image" : "user"}
            bodyClassName="space-y-2"
          >
            <label className="block space-y-0.5">
              <span>{k.type === "hide" ? "이미지 태그" : "이미지 이름과 속성"}</span>
              <input
                data-inspector-primary="1"
                data-pane-focus
                list="renpy-image-specs"
                value={specDraft}
                onChange={(e) => setSpecDraft(e.target.value)}
                className="w-full h-[24px] px-1.5 font-mono"
              />
              <datalist id="renpy-image-specs">
                {imageSpecs.map((s) => (<option key={s} value={s} />))}
              </datalist>
            </label>
            {k.type === "show" && (
              <label className="block space-y-0.5">
                <span>위치 (at)</span>
                <select value={posDraft} onChange={(e) => setPosDraft(e.target.value)} className="w-full h-[24px]">
                  {POSITIONS.map((p) => (<option key={p} value={p}>{p || "(기본값)"}</option>))}
                  <UnlistedOption value={k.position} listed={POSITIONS} />
                </select>
              </label>
            )}
            <label className="block space-y-0.5">
              <span>전환 효과 (with)</span>
              <select value={transDraft} onChange={(e) => setTransDraft(e.target.value)} className="w-full h-[24px]">
                {TRANSITIONS.map((t) => (<option key={t} value={t}>{t || "(없음)"}</option>))}
                <UnlistedOption value={k.transition} listed={TRANSITIONS} />
              </select>
            </label>
          </SectionCard>
        )}

        {k.type === "transition" && (
          <SectionCard asFieldset disabled={isReadOnly || busy || editing === "raw"} title="전환 효과 (with)" icon="wand" bodyClassName="space-y-2">
            <label className="block space-y-0.5">
              <span>효과 이름</span>
              <input
                data-inspector-primary="1"
                data-pane-focus
                list="renpy-trans-list"
                value={transDraft}
                onChange={(e) => setTransDraft(e.target.value)}
                className="w-full h-[24px] px-1.5 font-mono"
              />
              <datalist id="renpy-trans-list">
                {TRANSITIONS.filter(Boolean).map((t) => (<option key={t} value={t} />))}
              </datalist>
            </label>
          </SectionCard>
        )}

        {k.type === "audio" && (
          <SectionCard asFieldset disabled={isReadOnly || busy || editing === "raw"} title="오디오 설정" icon="sound" bodyClassName="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <label className="block space-y-0.5">
                <span>동작</span>
                <select value={audioAction} onChange={(e) => setAudioAction(e.target.value)} className="w-full h-[24px]">
                  <option value="play">play</option>
                  <option value="stop">stop</option>
                  <option value="queue">queue</option>
                </select>
              </label>
              <label className="block space-y-0.5">
                <span>채널</span>
                <select value={audioChannel} onChange={(e) => setAudioChannel(e.target.value)} className="w-full h-[24px]">
                  <option value="music">music</option>
                  <option value="sound">sound</option>
                  <option value="voice">voice</option>
                </select>
              </label>
            </div>
            {audioAction !== "stop" && (
              <>
                <label className="block space-y-0.5">
                  <span>파일</span>
                  <input
                    data-inspector-primary="1"
                    data-pane-focus
                    list="renpy-audio-files"
                    value={audioFile}
                    onChange={(e) => setAudioFile(e.target.value)}
                    className="w-full h-[24px] px-1.5 font-mono"
                  />
                  <datalist id="renpy-audio-files">
                    {audioFiles.map((f) => (<option key={f} value={f} />))}
                  </datalist>
                </label>
                <label className="block space-y-0.5">
                  <span>페이드 인 (초)</span>
                  <input value={audioFadein} onChange={(e) => setAudioFadein(e.target.value)} placeholder="예: 1.0" className="w-full h-[24px] px-1.5" />
                </label>
              </>
            )}
          </SectionCard>
        )}

        {(k.type === "label" || k.type === "jump" || k.type === "call") && (
          <SectionCard
            asFieldset
            disabled={isReadOnly || busy || editing === "raw"}
            title={k.type === "label" ? "라벨 정의" : `${k.type} 대상`}
            icon={k.type === "label" ? "tag_blue" : "bullet_go"}
            bodyClassName="space-y-2"
          >
            <input
              data-inspector-primary="1"
              data-pane-focus
              list={k.type === "label" ? undefined : "renpy-labels"}
              value={targetDraft}
              onChange={(e) => setTargetDraft(e.target.value)}
              aria-invalid={Boolean(nameError)}
              className="w-full h-[24px] px-1.5 font-mono"
            />
            {nameError && <p role="alert" className="text-[var(--ui-danger)] text-[10.5px]">{nameError}</p>}
            <datalist id="renpy-labels">
              {uniqueLabels.map((l) => (<option key={l} value={l} />))}
            </datalist>
          </SectionCard>
        )}

        {k.type === "menu" && (
          <SectionCard
            asFieldset
            disabled={isReadOnly || busy || editing === "raw"}
            title="선택지 편집"
            icon="chart_organisation"
            right={
              <button
                type="button"
                className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
                onClick={() => {
                  setEditing("form");
                  setMenuChoices((prev) => [
                    ...prev,
                    { text: "새 선택지", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
                  ]);
                }}
              >
                <SilkIcon name="add" size={11} /> 추가
              </button>
            }
            bodyClassName="space-y-1.5"
          >
            <p className="text-[10px] ui-muted">선택지 안의 대사·코드는 자동 보존됩니다.</p>
            <div className="space-y-1.5">
              {menuChoices.map((ch, idx) => (
                <div key={idx} className="win98-raised p-1.5 space-y-1">
                  <div className="flex gap-1">
                    <input
                      data-inspector-primary={idx === 0 ? "1" : undefined}
                      data-pane-focus={idx === 0 ? "" : undefined}
                      value={ch.text}
                      onChange={(e) => {
                        const next = [...menuChoices];
                        next[idx] = { ...next[idx], text: e.target.value };
                        setMenuChoices(next);
                      }}
                      className="flex-1 min-w-0 h-[22px] px-1.5"
                    />
                    <button
                      type="button"
                      aria-label="선택지 삭제"
                      disabled={menuChoices.length <= 1}
                      title={menuChoices.length <= 1 ? "메뉴에는 선택지가 최소 1개 필요합니다" : undefined}
                      className="win98-btn-compact !min-h-[22px] !px-1"
                      onClick={() => { setEditing("form"); setMenuChoices((prev) => prev.filter((_, i) => i !== idx)); }}
                    >
                      <SilkIcon name="delete" size={11} />
                    </button>
                  </div>
                  <input
                    list="renpy-labels-menu"
                    value={ch.jump_target ?? ""}
                    onChange={(e) => {
                      const next = [...menuChoices];
                      next[idx] = { ...next[idx], jump_target: e.target.value || null };
                      setMenuChoices(next);
                    }}
                    placeholder="jump 대상 라벨"
                    aria-invalid={Boolean(choiceError(ch))}
                    className="w-full h-[22px] px-1.5 font-mono text-[10px]"
                  />
                  {choiceError(ch) && <p role="alert" className="text-[var(--ui-danger)] text-[10.5px]">{choiceError(ch)}</p>}
                </div>
              ))}
              <datalist id="renpy-labels-menu">
                {uniqueLabels.map((l) => (<option key={l} value={l} />))}
              </datalist>
            </div>
          </SectionCard>
        )}

        <div className="border border-[var(--ui-border)] rounded bg-[var(--ui-surface)] overflow-hidden">
          <button
            type="button"
            disabled={Boolean(editing) || busy}
            aria-expanded={rawOpen}
            aria-controls="inspector-raw-patch"
            onClick={() => setRawOpen((v) => !v)}
            className="win98-plain-btn w-full px-2 py-1.5 flex items-center justify-between gap-1 text-[10.5px] font-bold text-[var(--ui-text-muted)] ui-row-hover"
          >
            <span className="inline-flex items-center gap-1">
              <SilkIcon name={rawOpen ? "bullet_toggle_minus" : "bullet_toggle_plus"} size={14} />
              원본 코드 편집
            </span>
            <span className="text-[9px] font-mono opacity-75">{rawOpen ? "접기" : "펼치기"}</span>
          </button>

          {rawOpen && (
            <div id="inspector-raw-patch" className="p-2 pt-1 space-y-1.5 border-t border-[var(--ui-border)]">
              <textarea
                disabled={isReadOnly || busy || editing === "form"}
                id="inspector-raw-textarea"
                data-inspector-primary={["raw_code", "define_image", "return"].includes(k.type) ? "1" : undefined}
                data-pane-focus={["raw_code", "define_image", "return"].includes(k.type) ? "" : undefined}
                rows={k.type === "raw_code" || k.type === "menu" ? 5 : 2}
                value={rawDraft}
                onChange={(e) => setRawDraft(e.target.value)}
                className="w-full p-1 font-mono text-[11px]"
              />
            </div>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-[var(--ui-danger)] p-1">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-1 border-t border-[var(--ui-border)] p-1">
        {editing && !isReadOnly && <span role="status" className="mr-auto text-[var(--ui-accent)]">● 수정 중</span>}
        <button type="button" className="win98-btn-compact" disabled={isReadOnly || !editing || busy} onClick={resetDrafts} title="되돌리기 (Esc)">되돌리기</button>
        <button type="button" className="win98-btn-compact win98-btn-primary" disabled={isReadOnly || !editing || busy} onClick={() => void applyDraft()} title="적용 (Ctrl+Enter)">적용 Ctrl+↵</button>
      </div>
      <dialog
        ref={guard.dialog}
        className="draft-dialog"
        aria-label="미적용 변경 사항"
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onCancel={(e) => {
          if (busy) {
            e.preventDefault();
            return;
          }
          guard.finish(false);
        }}
      >
        <strong>수정한 내용을 스크립트에 적용할까요?</strong>
        <p className="my-3">L{askedLine} · 버리면 입력한 내용이 사라집니다.</p>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} className="win98-btn-compact" onClick={() => guard.finish(false)}>취소</button>
          <button type="button" disabled={busy} className="win98-btn-compact" onClick={() => { resetDrafts(); guard.finish(true); }}>버리기</button>
          <button type="button" disabled={busy} className="win98-btn-compact win98-btn-primary" onClick={() => void applyDraft()}>적용</button>
        </div>
      </dialog>
    </div>
  );
}
