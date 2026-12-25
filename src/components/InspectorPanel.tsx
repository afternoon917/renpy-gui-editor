import { useEffect, useState } from "react";
import { Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import type { BlockKind, MenuChoice } from "../lib/types";
import { useEditorStore } from "../store/editorStore";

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
      <aside className="w-[290px] shrink-0 border-l border-studio-border bg-studio-panel p-4 flex flex-col items-center justify-center text-center text-xs text-studio-muted">
        <SlidersHorizontal className="w-7 h-7 mb-2 opacity-40" />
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

  const allLabels = (projectIndex?.scripts ?? []).flatMap((s) => s.labels.map((l) => l.name));
  const uniqueLabels = Array.from(new Set(allLabels));
  const imageSpecs = (projectIndex?.images ?? []).map((i) => i.spec);
  const audioFiles = (projectIndex?.audio ?? []).map((a) => a.rel_path);

  const k = block.kind;

  return (
    <aside className="w-[290px] shrink-0 border-l border-studio-border bg-studio-panel flex flex-col min-h-0">
      <div className="px-3 py-2.5 border-b border-studio-border flex items-center justify-between bg-studio-bg/50 shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
          <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
          <span>속성 인스펙터</span>
        </div>
        <span className="text-[10px] font-mono text-studio-muted">
          L{block.start_line}
          {block.end_line !== block.start_line ? `–${block.end_line}` : ""} · {k.type}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {k.type === "dialogue" && (
          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-studio-muted">화자 (Speaker)</span>
              <select
                value={speakerDraft}
                onChange={(e) => setSpeakerDraft(e.target.value)}
                className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
              >
                <option value="">(나레이션)</option>
                {(projectIndex?.characters ?? []).map((c) => (
                  <option key={c.var_name} value={c.var_name}>
                    {c.display_name} ({c.var_name})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-studio-muted">표정 속성 (선택)</span>
              <input
                value={attrsDraft}
                onChange={(e) => setAttrsDraft(e.target.value)}
                placeholder="예: happy, surprised"
                className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-studio-muted">대사 내용</span>
              <textarea
                rows={4}
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white leading-relaxed"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-studio-muted">전환 효과 (with)</span>
              <select
                value={transDraft}
                onChange={(e) => setTransDraft(e.target.value)}
                className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
              >
                {TRANSITIONS.map((t) => (
                  <option key={t} value={t}>
                    {t || "(없음)"}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={() =>
                commitKind({
                  type: "dialogue",
                  speaker: speakerDraft || null,
                  attrs: attrsDraft.split(/\s+/).filter(Boolean),
                  text: textDraft,
                  transition: transDraft || null,
                })
              }
              className="w-full py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition"
            >
              대사 적용
            </button>
          </div>
        )}

        {(k.type === "scene" || k.type === "show" || k.type === "hide") && (
          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-studio-muted">
                {k.type === "hide" ? "퇴장할 이미지 태그" : "이미지 스펙"}
              </span>
              <input
                list="renpy-image-specs"
                value={specDraft}
                onChange={(e) => setSpecDraft(e.target.value)}
                className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white font-mono"
              />
              <datalist id="renpy-image-specs">
                {imageSpecs.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>

            {k.type === "show" && (
              <label className="block space-y-1">
                <span className="text-[11px] text-studio-muted">배치 위치 (at)</span>
                <select
                  value={posDraft}
                  onChange={(e) => setPosDraft(e.target.value)}
                  className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
                >
                  {POSITIONS.map((p) => (
                    <option key={p} value={p}>
                      {p || "(기본값)"}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-[11px] text-studio-muted">전환 효과 (with)</span>
              <select
                value={transDraft}
                onChange={(e) => setTransDraft(e.target.value)}
                className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
              >
                {TRANSITIONS.map((t) => (
                  <option key={t} value={t}>
                    {t || "(없음)"}
                  </option>
                ))}
              </select>
            </label>

            <button
              onClick={() => {
                if (k.type === "scene") {
                  commitKind({ type: "scene", image_spec: specDraft, transition: transDraft || null });
                } else if (k.type === "show") {
                  commitKind({ type: "show", image_spec: specDraft, position: posDraft || null, transition: transDraft || null });
                } else {
                  commitKind({ type: "hide", tag: specDraft, transition: transDraft || null });
                }
              }}
              className="w-full py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition"
            >
              적용
            </button>
          </div>
        )}

        {k.type === "audio" && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-studio-muted">동작</span>
                <select
                  value={audioAction}
                  onChange={(e) => setAudioAction(e.target.value)}
                  className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
                >
                  <option value="play">play</option>
                  <option value="stop">stop</option>
                  <option value="queue">queue</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-studio-muted">채널</span>
                <select
                  value={audioChannel}
                  onChange={(e) => setAudioChannel(e.target.value)}
                  className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
                >
                  <option value="music">music (BGM)</option>
                  <option value="sound">sound (SFX)</option>
                  <option value="voice">voice</option>
                </select>
              </label>
            </div>
            {audioAction !== "stop" && (
              <>
                <label className="block space-y-1">
                  <span className="text-[11px] text-studio-muted">오디오 파일</span>
                  <input
                    list="renpy-audio-files"
                    value={audioFile}
                    onChange={(e) => setAudioFile(e.target.value)}
                    className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white font-mono"
                  />
                  <datalist id="renpy-audio-files">
                    {audioFiles.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-studio-muted">fadein (초, 선택)</span>
                  <input
                    value={audioFadein}
                    onChange={(e) => setAudioFadein(e.target.value)}
                    placeholder="예: 1.0"
                    className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white"
                  />
                </label>
              </>
            )}
            <button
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
              className="w-full py-2 rounded-md bg-pink-600 hover:bg-pink-500 text-white font-semibold transition"
            >
              오디오 적용
            </button>
          </div>
        )}

        {(k.type === "label" || k.type === "jump" || k.type === "call") && (
          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-studio-muted">
                {k.type === "label" ? "라벨 이름" : "이동 대상 라벨"}
              </span>
              <input
                list={k.type === "label" ? undefined : "renpy-labels"}
                value={targetDraft}
                onChange={(e) => setTargetDraft(e.target.value)}
                className="w-full px-2 py-1.5 rounded bg-studio-bg border border-studio-border text-white font-mono"
              />
              <datalist id="renpy-labels">
                {uniqueLabels.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </label>
            <button
              onClick={() => {
                if (k.type === "label") commitKind({ type: "label", name: targetDraft });
                else if (k.type === "jump") commitKind({ type: "jump", target: targetDraft });
                else commitKind({ type: "call", target: targetDraft });
              }}
              className="w-full py-2 rounded-md bg-purple-600 hover:bg-purple-500 text-white font-semibold transition"
            >
              적용
            </button>
          </div>
        )}

        {k.type === "menu" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-studio-muted">선택지 목록</span>
              <button
                onClick={() =>
                  setMenuChoices((prev) => [
                    ...prev,
                    { text: "새 선택지", condition: null, start_line: 0, end_line: 0, jump_target: null, call_target: null },
                  ])
                }
                className="text-[11px] text-amber-300 hover:text-white flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3" /> 추가
              </button>
            </div>
            <div className="space-y-2">
              {menuChoices.map((ch, idx) => (
                <div key={idx} className="p-2 rounded bg-studio-bg border border-studio-border space-y-1.5">
                  <div className="flex gap-1">
                    <input
                      value={ch.text}
                      onChange={(e) => {
                        const next = [...menuChoices];
                        next[idx] = { ...next[idx], text: e.target.value };
                        setMenuChoices(next);
                      }}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-studio-surface border border-studio-border text-white"
                    />
                    <button
                      onClick={() => setMenuChoices((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 rounded text-rose-300 hover:bg-rose-600/30"
                    >
                      <Trash2 className="w-3 h-3" />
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
                    className="w-full px-2 py-1 rounded bg-studio-surface border border-studio-border text-[11px] font-mono text-amber-200"
                  />
                </div>
              ))}
              <datalist id="renpy-labels-menu">
                {uniqueLabels.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </div>
            <p className="text-[10px] text-studio-muted leading-snug">
              ※ 선택지 내부에 Python 변수 조작(<code className="text-indigo-300">$ affinity += 1</code>)이 있다면 아래 원본 코드 편집으로 수정하면 손실 없이 보존됩니다.
            </p>
            <button
              onClick={() => commitKind({ type: "menu", caption: k.caption, choices: menuChoices })}
              className="w-full py-2 rounded-md bg-amber-600 hover:bg-amber-500 text-white font-semibold transition"
            >
              선택지 재작성 적용
            </button>
          </div>
        )}

        <div className="pt-2 border-t border-studio-border space-y-1.5">
          <div className="text-[11px] text-studio-muted">원본 줄 직접 패치</div>
          <textarea
            rows={k.type === "raw_code" || k.type === "menu" ? 5 : 2}
            value={rawDraft}
            onChange={(e) => setRawDraft(e.target.value)}
            className="w-full px-2 py-1.5 rounded bg-[#0a0e16] border border-studio-border font-mono text-[11px] text-slate-200"
          />
          <button
            onClick={commitRaw}
            className="w-full py-1.5 rounded bg-studio-elevated hover:bg-slate-600 text-slate-100 text-[11px] font-medium transition"
          >
            원본 줄 반영
          </button>
        </div>
      </div>
    </aside>
  );
}
