import { useEffect, useState } from "react";
import type { BlockKind, MenuChoice } from "../lib/types";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";

const TRANSITIONS = ["", "dissolve", "fade", "vpunch", "hpunch", "Pixellate(1.0, 5)"];
const POSITIONS = ["", "left", "center", "right", "truecenter"];

export function InspectorPanel() {
  const { blocks, selectedBlockIndex, projectIndex, applyEdit } = useEditorStore();
  const block = selectedBlockIndex !== null ? blocks[selectedBlockIndex] : undefined;

  const [rawDraft, setRawDraft] = useState("");
  const [textDraft, setTextDraft] = useState("");
  const [speakerDraft, setSpeakerDraft] = useState("");
  const [attrsDraft, setAttrsDraft] = useState("");
  const [transDraft, setTransDraft] = useState("");
  const [specDraft, setSpecDraft] = useState("");
  const [posDraft, setPosDraft] = useState("");
  const [targetDraft, setTargetDraft] = useState("");
  const [audioAction, setAudioAction] = useState("play");
  const [audioChannel, setAudioChannel] = useState("music");
  const [audioFile, setAudioFile] = useState("");
  const [audioFadein, setAudioFadein] = useState("");
  const [menuChoices, setMenuChoices] = useState<MenuChoice[]>([]);

  useEffect(() => {
    if (!block) return;
    setRawDraft(block.raw_text);
    const k = block.kind;
    if (k.type === "dialogue") {
      setSpeakerDraft(k.speaker ?? "");
      setAttrsDraft(k.attrs.join(" "));
      setTextDraft(k.text);
      setTransDraft(k.transition ?? "");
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
  }, [block?.start_line, block?.end_line, block?.raw_text]);

  if (!block) {
    return (
      <aside className="w-[276px] shrink-0 win98-panel p-2 flex flex-col items-center justify-center text-center text-[11px] text-[#555]">
        <SilkIcon name="wrench" size={16} className="mb-1.5" />
        <p>블록 또는 코드 줄을 선택하면</p>
        <p>여기서 속성을 편집할 수 있습니다.</p>
      </aside>
    );
  }

  const commitKind = (kind: BlockKind) => {
    void applyEdit(
      { op: "replace_kind", start_line: block.start_line, end_line: block.end_line, indent: block.indent, kind },
      block.start_line,
    );
  };

  const commitRaw = () => {
    void applyEdit(
      { op: "replace", start_line: block.start_line, end_line: block.end_line, replacement: rawDraft },
      block.start_line,
    );
  };

  const allLabels = (projectIndex?.scripts ?? [])
    .filter((s) => !s.rel_path.startsWith("tl/"))
    .flatMap((s) => s.labels.map((l) => l.name));
  const uniqueLabels = Array.from(new Set(allLabels));
  const imageSpecs = (projectIndex?.images ?? []).filter((i) => !i.is_gui).map((i) => i.spec);
  const audioFiles = (projectIndex?.audio ?? []).map((a) => a.rel_path);
  const k = block.kind;

  return (
    <aside className="w-[276px] shrink-0 win98-panel flex flex-col min-h-0 p-1 gap-1">
      <div className="win98-titlebar-sm flex items-center justify-between shrink-0">
        <span className="inline-flex items-center gap-1">
          <SilkIcon name="wrench" size={13} />
          속성 인스펙터
        </span>
        <span className="text-[10px] font-mono font-normal">
          L{block.start_line}{block.end_line !== block.start_line ? `–${block.end_line}` : ""}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5 space-y-2 text-[11px]">
        {k.type === "dialogue" && (
          <fieldset className="p-2 space-y-2">
            <legend>대사 편집</legend>
            <label className="block space-y-0.5">
              <span>화자 (Speaker)</span>
              <select value={speakerDraft} onChange={(e) => setSpeakerDraft(e.target.value)} className="w-full h-[22px]">
                <option value="">(나레이션)</option>
                {(projectIndex?.characters ?? []).map((c) => (
                  <option key={c.var_name} value={c.var_name}>
                    {c.display_name} ({c.var_name})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-0.5">
              <span>표정 속성 (선택)</span>
              <input value={attrsDraft} onChange={(e) => setAttrsDraft(e.target.value)} placeholder="예: smile, surprised" className="w-full h-[22px] px-1" />
            </label>
            <label className="block space-y-0.5">
              <span>대사 내용</span>
              <textarea rows={4} value={textDraft} onChange={(e) => setTextDraft(e.target.value)} className="w-full p-1 leading-relaxed" />
            </label>
            <label className="block space-y-0.5">
              <span>전환 효과 (with)</span>
              <select value={transDraft} onChange={(e) => setTransDraft(e.target.value)} className="w-full h-[22px]">
                {TRANSITIONS.map((t) => (
                  <option key={t} value={t}>{t || "(없음)"}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary w-full"
              onClick={() =>
                commitKind({
                  type: "dialogue",
                  speaker: speakerDraft || null,
                  attrs: attrsDraft.split(/\s+/).filter(Boolean),
                  text: textDraft,
                  transition: transDraft || null,
                })
              }
            >
              <SilkIcon name="accept" size={12} /> 대사 적용
            </button>
          </fieldset>
        )}

        {(k.type === "scene" || k.type === "show" || k.type === "hide") && (
          <fieldset className="p-2 space-y-2">
            <legend>{k.type === "scene" ? "배경 연출" : k.type === "show" ? "캐릭터 표시" : "캐릭터 퇴장"}</legend>
            <label className="block space-y-0.5">
              <span>{k.type === "hide" ? "이미지 태그" : "이미지 스펙"}</span>
              <input list="renpy-image-specs" value={specDraft} onChange={(e) => setSpecDraft(e.target.value)} className="w-full h-[22px] px-1 font-mono" />
              <datalist id="renpy-image-specs">
                {imageSpecs.map((s) => (<option key={s} value={s} />))}
              </datalist>
            </label>
            {k.type === "show" && (
              <label className="block space-y-0.5">
                <span>위치 (at)</span>
                <select value={posDraft} onChange={(e) => setPosDraft(e.target.value)} className="w-full h-[22px]">
                  {POSITIONS.map((p) => (<option key={p} value={p}>{p || "(기본값)"}</option>))}
                </select>
              </label>
            )}
            <label className="block space-y-0.5">
              <span>전환 효과 (with)</span>
              <select value={transDraft} onChange={(e) => setTransDraft(e.target.value)} className="w-full h-[22px]">
                {TRANSITIONS.map((t) => (<option key={t} value={t}>{t || "(없음)"}</option>))}
              </select>
            </label>
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary w-full"
              onClick={() => {
                if (k.type === "scene") commitKind({ type: "scene", image_spec: specDraft, transition: transDraft || null });
                else if (k.type === "show") commitKind({ type: "show", image_spec: specDraft, position: posDraft || null, transition: transDraft || null });
                else commitKind({ type: "hide", tag: specDraft, transition: transDraft || null });
              }}
            >
              <SilkIcon name="accept" size={12} /> 적용
            </button>
          </fieldset>
        )}

        {k.type === "transition" && (
          <fieldset className="p-2 space-y-2">
            <legend>전환 효과 (with)</legend>
            <label className="block space-y-0.5">
              <span>효과 이름</span>
              <input list="renpy-trans-list" value={transDraft} onChange={(e) => setTransDraft(e.target.value)} className="w-full h-[22px] px-1 font-mono" />
              <datalist id="renpy-trans-list">
                {TRANSITIONS.filter(Boolean).map((t) => (<option key={t} value={t} />))}
              </datalist>
            </label>
            <button type="button" className="win98-btn-compact win98-btn-primary w-full" onClick={() => commitKind({ type: "transition", effect: transDraft || "dissolve" })}>
              <SilkIcon name="accept" size={12} /> 전환 적용
            </button>
          </fieldset>
        )}

        {k.type === "audio" && (
          <fieldset className="p-2 space-y-2">
            <legend>오디오 설정</legend>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="block space-y-0.5">
                <span>동작</span>
                <select value={audioAction} onChange={(e) => setAudioAction(e.target.value)} className="w-full h-[22px]">
                  <option value="play">play</option>
                  <option value="stop">stop</option>
                  <option value="queue">queue</option>
                </select>
              </label>
              <label className="block space-y-0.5">
                <span>채널</span>
                <select value={audioChannel} onChange={(e) => setAudioChannel(e.target.value)} className="w-full h-[22px]">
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
                  <input list="renpy-audio-files" value={audioFile} onChange={(e) => setAudioFile(e.target.value)} className="w-full h-[22px] px-1 font-mono" />
                  <datalist id="renpy-audio-files">
                    {audioFiles.map((f) => (<option key={f} value={f} />))}
                  </datalist>
                </label>
                <label className="block space-y-0.5">
                  <span>fadein (초)</span>
                  <input value={audioFadein} onChange={(e) => setAudioFadein(e.target.value)} placeholder="예: 1.0" className="w-full h-[22px] px-1" />
                </label>
              </>
            )}
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary w-full"
              onClick={() =>
                commitKind({
                  type: "audio",
                  action: audioAction,
                  channel: audioChannel,
                  file: audioAction === "stop" ? null : audioFile,
                  fadein: audioFadein || null,
                  fadeout: null,
                  loop_audio: null,
                })
              }
            >
              <SilkIcon name="accept" size={12} /> 오디오 적용
            </button>
          </fieldset>
        )}

        {(k.type === "label" || k.type === "jump" || k.type === "call") && (
          <fieldset className="p-2 space-y-2">
            <legend>{k.type === "label" ? "라벨 정의" : `${k.type} 대상`}</legend>
            <input list={k.type === "label" ? undefined : "renpy-labels"} value={targetDraft} onChange={(e) => setTargetDraft(e.target.value)} className="w-full h-[22px] px-1 font-mono" />
            <datalist id="renpy-labels">
              {uniqueLabels.map((l) => (<option key={l} value={l} />))}
            </datalist>
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary w-full"
              onClick={() => {
                if (k.type === "label") commitKind({ type: "label", name: targetDraft });
                else if (k.type === "jump") commitKind({ type: "jump", target: targetDraft });
                else commitKind({ type: "call", target: targetDraft });
              }}
            >
              <SilkIcon name="accept" size={12} /> 적용
            </button>
          </fieldset>
        )}

        {k.type === "menu" && (
          <fieldset className="p-2 space-y-2">
            <legend>선택지 편집</legend>
            <div className="flex justify-end">
              <button
                type="button"
                className="win98-btn-compact !min-h-[19px] text-[10px]"
                onClick={() =>
                  setMenuChoices((prev) => [
                    ...prev,
                    { text: "새 선택지", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
                  ])
                }
              >
                <SilkIcon name="add" size={11} /> 추가
              </button>
            </div>
            <div className="space-y-1.5">
              {menuChoices.map((ch, idx) => (
                <div key={idx} className="win98-raised p-1.5 space-y-1">
                  <div className="flex gap-1">
                    <input
                      value={ch.text}
                      onChange={(e) => {
                        const next = [...menuChoices];
                        next[idx] = { ...next[idx], text: e.target.value };
                        setMenuChoices(next);
                      }}
                      className="flex-1 min-w-0 h-[21px] px-1"
                    />
                    <button
                      type="button"
                      className="win98-btn-compact !min-h-[21px] !px-1"
                      onClick={() => setMenuChoices((prev) => prev.filter((_, i) => i !== idx))}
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
                    className="w-full h-[21px] px-1 font-mono text-[10px]"
                  />
                </div>
              ))}
              <datalist id="renpy-labels-menu">
                {uniqueLabels.map((l) => (<option key={l} value={l} />))}
              </datalist>
            </div>
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary w-full"
              onClick={() => commitKind({ type: "menu", caption: k.caption, caption_speaker: k.caption_speaker ?? null, choices: menuChoices })}
            >
              <SilkIcon name="accept" size={12} /> 선택지 적용
            </button>
          </fieldset>
        )}

        <fieldset className="p-2 space-y-1.5">
          <legend>원본 줄 직접 패치</legend>
          <textarea
            rows={k.type === "raw_code" || k.type === "menu" ? 5 : 2}
            value={rawDraft}
            onChange={(e) => setRawDraft(e.target.value)}
            className="w-full p-1 font-mono text-[11px]"
          />
          <button type="button" className="win98-btn-compact w-full" onClick={commitRaw}>
            <SilkIcon name="tick" size={12} /> 원본 줄 반영
          </button>
        </fieldset>
      </div>
    </aside>
  );
}
