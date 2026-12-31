import { useState, useRef, useEffect, useMemo } from "react";
import {
  audioDefaults,
  audioValid,
  audioPath,
  requiresRender,
  channels,
  playback,
  bakedRegion,
  nearestZero,
  renderSound,
  renderWav,
  seamWarnings,
  trimSilence,
  type AudioRole,
  type LoopRegion,
  type AudioEditSpec,
} from "../lib/assetEdit";
import { EditorBody, Slider, useEdits, type PanelProps, type Output } from "./AssetEditor";
import type { BlockKind } from "../lib/types";
import { useAssetDockSlots } from "./dock/AssetDockSlots";

function audioKind(path: string, role: AudioRole, r: LoopRegion, duration: number): BlockKind {
  return {
    type: "audio",
    action: "play",
    channel: role === "BGM" ? "music" : role === "음성" ? "voice" : "sound",
    file: audioPath(path, r, duration),
    fadein: null,
    fadeout: null,
    loop_audio: r.mode !== "once",
  };
}
const ms = (v: number) => Number(v.toFixed(3));

export function AudioPanel(props: PanelProps & { audio: AudioBuffer }) {
  const { audio: b } = props,
    d = b.duration;
  const stageSlot = useAssetDockSlots().asset_stage;
  const { value: e, change, history, gesture } = useEdits(audioDefaults(d));
  const { from, to, repeat, loop } = playback(e, d);
  const [zoom, setZoom] = useState(1),
    [scroll, setScroll] = useState(0),
    [seam, setSeam] = useState(3);
  const [msg, setMsg] = useState(""),
    [playing, setPlaying] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [marker, setMarker] = useState<"start" | "end">("start");
  const playhead = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const context = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const generation = useRef(0);
  const raf = useRef(0);
  const viewport = useRef({ offset: 0, visible: d });
  const valid = audioValid(e, d);
  const warnings = valid && loop ? seamWarnings(b, repeat, to) : [];
  const visible = d / zoom;
  const offset = scroll * (d - visible);
  viewport.current = { offset, visible };
  const needsCopy = requiresRender(e);
  const tracks = useMemo(() => channels(b), [b]);
  useEffect(() => {
    if (!canvas.current) return;
    const ctx = canvas.current.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 1200, 300);
    ctx.fillStyle = "#80e6d6";
    const step = Math.max(1, Math.floor((visible * b.sampleRate) / 220000));
    for (let x = 0; x < 1200; x++) {
      const begin = Math.floor((offset + (x * visible) / 1200) * b.sampleRate);
      const end = Math.min(b.length, Math.ceil((offset + ((x + 1) * visible) / 1200) * b.sampleRate));
      let peak = 0;
      for (const t of tracks) for (let i = begin; i < end; i += step) peak = Math.max(peak, Math.abs(t[i]));
      ctx.fillRect(x, 150 - peak * 148, 1, Math.max(1, peak * 296));
    }
  }, [b, tracks, visible, offset, stageSlot]);
  function stop() {
    generation.current++;
    cancelAnimationFrame(raf.current);
    if (playhead.current) playhead.current.hidden = true;
    source.current?.stop();
    source.current = null;
    setPlaying(false);
  }
  useEffect(() => {
    stop();
    setMsg("");
  }, [e, seam]);
  // 정지 버튼이 화면에서 사라지면 소리만 남지 않게 멈춘다.
  useEffect(() => {
    if (props.stageHidden || !stageSlot) stop();
  }, [props.stageHidden, stageSlot]);
  useEffect(
    () => () => {
      generation.current++;
      cancelAnimationFrame(raf.current);
      void context.current?.close();
    },
    [],
  );

  async function play(mode: "original" | "edited" | "seam") {
    stop();
    setMsg("");
    setPlaying(true);
    const token = generation.current;
    try {
      const ctx = (context.current ??= new AudioContext());
      await ctx.resume();
      let buffer = b,
        a = repeat,
        end = to,
        start = from;
      if (mode === "original") {
        a = 0;
        start = 0;
        end = d;
      } else if (needsCopy) {
        const result = await renderSound(b, e);
        if (token !== generation.current) return;
        buffer = result.buffer;
        a = result.loopStart;
        start = 0;
        end = buffer.duration;
        if (result.clipped) setMsg("출력 피크 초과 · 음량을 줄여 주세요.");
      }
      if (token !== generation.current) return;
      const src = ctx.createBufferSource();
      if (mode === "seam") {
        const rate = buffer.sampleRate;
        const last = Math.min(buffer.length, Math.round(end * rate)),
          first = Math.max(0, Math.round(a * rate));
        const n = Math.min(last - first, Math.round(seam * rate));
        if (n <= 0) throw new Error("접합부를 재생할 수 없는 구간입니다.");
        const section = ctx.createBuffer(buffer.numberOfChannels, n * 2, rate);
        channels(buffer).forEach((t, i) => {
          const out = section.getChannelData(i);
          out.set(t.subarray(last - n, last));
          out.set(t.subarray(first, first + n), n);
          // Soften only the outer preview boundary. Leave the actual seam untouched.
          const fade = Math.min(Math.floor(n / 4), Math.round(rate * 0.008));
          for (let j = 0; j < fade; j++) {
            out[j] *= j / fade;
            out[out.length - 1 - j] *= j / fade;
          }
        });
        buffer = section;
        start = 0;
        a = 0;
        end = buffer.duration;
      }
      src.buffer = buffer;
      src.loop = mode !== "original" && loop;
      src.loopStart = a;
      src.loopEnd = end;
      src.connect(ctx.destination);
      source.current = src;
      src.onended = () => {
        if (token === generation.current) {
          source.current = null;
          stop();
        }
      };
      const began = ctx.currentTime;
      function drawHead() {
        if (token !== generation.current || !playhead.current) return;
        const elapsed = ctx.currentTime - began;
        const t = elapsed + start < end ? elapsed + start : a + ((elapsed + start - end) % (end - a));
        const seconds =
          mode === "seam"
            ? t < end / 2
              ? to + (t - end / 2) * e.speed
              : repeat + (e.cross + t) * e.speed - (end / 2) * e.speed
            : needsCopy && mode !== "original"
              ? from + t * e.speed
              : t;
        const view = viewport.current;
        playhead.current.hidden = false;
        playhead.current.style.left = ((seconds - view.offset) / view.visible) * 100 + "%";
        raf.current = requestAnimationFrame(drawHead);
      }
      drawHead();
      if (src.loop) src.start(0, start);
      else src.start(0, start, end - start);
    } catch (err) {
      if (token === generation.current) {
        setPlaying(false);
        setMsg(String(err));
      }
    }
  }
  async function output(): Promise<Output> {
    stop();
    const { buffer, loopStart, clipped } = await renderSound(b, e);
    if (clipped) setMsg("출력 피크 초과 · 음량을 확인하세요.");
    const blob = renderWav(buffer, { start: 0, end: buffer.duration, fadeIn: 0, fadeOut: 0, gain: 100 });
    return {
      blob,
      extension: "wav",
      kind: (path) => audioKind(path, e.role, bakedRegion(e, loopStart, buffer.duration), buffer.duration),
    };
  }
  function mark(k: "start" | "end", v: number) {
    if (!isFinite(v)) return;
    const t = Math.max(0, Math.min(d, v));
    change({ [k]: t, mode: e.mode === "whole" ? "region" : e.mode });
  }
  function slider(k: keyof AudioEditSpec, label: string, min: number, max: number, step = 1, unit = "") {
    return (
      <Slider
        label={label}
        min={min}
        max={max}
        step={step}
        unit={unit}
        value={Number(e[k])}
        onChange={(v) => change({ [k]: v })}
      />
    );
  }
  const pct = (t: number) => ((t - offset) / visible) * 100 + "%";
  const drag = useRef<"start" | "end" | null>(null);
  const path = audioPath(props.asset.rel_path, e, d);
  return (
    <EditorBody
      {...props}
      gesture={gesture}
      valid={valid}
      output={output}
      original={needsCopy ? undefined : () => ({ kind: (p) => audioKind(p, e.role, e, d) })}
      extra={<small>사본 · WAV 48 kHz</small>}
      stage={
        <div className="asset-stage">
          <div className="tools">
            {history}
            <select
              aria-label="파형 확대"
              value={zoom}
              onChange={(ev) => {
                setZoom(+ev.target.value);
                setScroll(0);
              }}
            >
              {[1, 2, 4, 8, 16, 32, 64].map((z) => (
                <option value={z} key={z}>
                  {z}×
                </option>
              ))}
            </select>
            <span>
              {ms(d)}초 · {b.numberOfChannels}ch
            </span>
          </div>
          <div className="tools">
            {(["start", "end"] as const).map((k, i) => (
              <div key={k} className="tools">
                <button aria-pressed={marker === k} onClick={() => setMarker(k)}>
                  {i ? "B" : "A"}
                </button>
                <input
                  type="number"
                  aria-label={i ? "B 종료" : "A 시작"}
                  key={e[k]}
                  defaultValue={ms(e[k])}
                  min="0"
                  max={d}
                  step=".001"
                  onBlur={(ev) => {
                    if (ev.target.value !== "" && +ev.target.value !== ms(e[k]))
                      mark(k, ev.target.valueAsNumber);
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter") ev.currentTarget.blur();
                  }}
                />
              </div>
            ))}
            <button onClick={() => mark(marker, nearestZero(b, e[marker]))}>제로 크로싱</button>
          </div>
          <div
            className="waveform"
            onPointerDown={(ev) => {
              ev.currentTarget.setPointerCapture(ev.pointerId);
              const r = ev.currentTarget.getBoundingClientRect();
              const t = offset + ((ev.clientX - r.left) * visible) / r.width;
              const near = (v: number) => (Math.abs(t - v) * r.width) / visible < 18;
              const k = near(e.start) ? "start" : near(e.end) ? "end" : marker;
              drag.current = k;
              setMarker(k);
              mark(k, ms(t));
            }}
            onPointerMove={(ev) => {
              const r = ev.currentTarget.getBoundingClientRect();
              const t = ms(offset + ((ev.clientX - r.left) * visible) / r.width);
              setCursor(t);
              if (drag.current) mark(drag.current, t);
            }}
            onLostPointerCapture={() => (drag.current = null)}
            onPointerLeave={() => setCursor(null)}
          >
            <div
              className="selection"
              style={{ left: pct(e.start), width: ((e.end - e.start) / visible) * 100 + "%" }}
            />
            <canvas ref={canvas} width="1200" height="300" />
            <div
              hidden
              ref={playhead}
              style={{
                position: "absolute",
                height: "100%",
                width: 2,
                background: "white",
                boxShadow: "0 0 4px #123",
              }}
            />
            <i style={{ left: pct(e.start) }}>A</i>
            <i style={{ left: pct(e.end), transform: "translateX(-100%)" }}>B</i>
          </div>
          <div className="ruler">
            <span>{ms(offset)}s</span>
            <span>{cursor !== null ? cursor + "s" : "A/B 선택 후 파형을 드래그하세요"}</span>
            <span>{ms(offset + visible)}s</span>
          </div>
          {zoom > 1 && (
            <input
              aria-label="파형 이동"
              type="range"
              value={scroll}
              min={0}
              max={1}
              step={0.001}
              onChange={(ev) => setScroll(+ev.target.value)}
            />
          )}
          <div className="tools">
            <button onClick={() => void play("original")}>원본</button>
            <button className="primary" disabled={!valid} onClick={() => void play("edited")}>
              ▶ {loop ? "반복 듣기" : "편집본 듣기"}
            </button>
            <button disabled={!playing} onClick={stop}>
              ■ 정지
            </button>
            {loop && (
              <>
                <button disabled={!valid} onClick={() => void play("seam")}>
                  접합부 듣기
                </button>
                <select
                  aria-label="접합부 앞뒤 시간"
                  value={seam}
                  onChange={(ev) => setSeam(+ev.target.value)}
                >
                  {[1, 3, 5].map((n) => (
                    <option key={n} value={n}>
                      전후 {n}초
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          <small role="status">
            {!valid
              ? "A와 B 순서, 크로스페이드 길이, 필터 주파수를 확인하세요."
              : msg ||
                (loop
                  ? "원본 접합부 · " + (warnings.join(" · ") || "뚜렷한 불연속 없음")
                  : "구간 길이 " + ms((to - from) / e.speed) + "초")}
          </small>
          <code>
            {needsCopy ? "효과를 적용한 WAV 사본으로 삽입합니다." : path + (loop ? " loop" : " noloop")}
          </code>
        </div>
      }
      inspector={
        <aside>
          <strong>용도 및 반복</strong>
          <div className="looks roles">
            {(["BGM", "효과음", "환경음", "음성"] as AudioRole[]).map((role) => (
              <button
                key={role}
                aria-pressed={role === e.role}
                onClick={() => {
                  if (role !== e.role)
                    change({
                      role,
                      mode: role === "BGM" || role === "환경음" ? "whole" : "once",
                      start: 0,
                      end: d,
                      cross: 0,
                    });
                }}
              >
                {role}
              </button>
            ))}
          </div>
          <select
            aria-label="반복 방식"
            value={e.mode}
            onChange={(ev) => {
              const mode = ev.target.value as LoopRegion["mode"];
              change({
                mode,
                ...(mode === "whole" ? { start: 0, end: d } : {}),
                ...(mode === "once" ? { cross: 0 } : {}),
                ...(mode === "intro" ? { reverse: false } : {}),
              });
            }}
          >
            <option value="once">A → B · 한 번</option>
            <option value="whole">전체 반복</option>
            <option value="region">A → B 반복</option>
            <option value="intro">인트로 후 A → B 반복</option>
          </select>
          {loop && slider("cross", "크로스페이드", 0, Math.min(5, d / 2), 0.001, "초")}
          {e.cross > 0 && (
            <small>겹쳐진 첫 구간만큼 반복 시작점을 이동합니다. 삽입 시 루프 위치가 기록됩니다.</small>
          )}
          <button
            onClick={() => {
              try {
                change({ ...trimSilence(b), mode: loop ? "region" : "once" });
              } catch (err) {
                setMsg(String(err));
              }
            }}
          >
            앞뒤 무음 제거
          </button>
          <label>
            <input
              type="checkbox"
              checked={e.normalize}
              onChange={() => change({ normalize: !e.normalize })}
            />{" "}
            피크 정규화 · −1 dB
          </label>
          {slider("gain", "음량", 0, 200, 1, "%")}
          {slider("fadeIn", "페이드 인", 0, Math.min(d, 10), 0.01, "초")}
          {slider("fadeOut", "페이드 아웃", 0, Math.min(d, 10), 0.01, "초")}
          <details open={e.role === "효과음"}>
            <summary>속도 및 방향</summary>
            {slider("speed", "재생 속도", 0.5, 2, 0.01, "×")}
            <small>피치 연동 · {(12 * Math.log2(e.speed)).toFixed(2)} 반음</small>
            <label>
              <input
                type="checkbox"
                disabled={e.mode === "intro"}
                checked={e.reverse}
                onChange={() => change({ reverse: !e.reverse })}
              />{" "}
              역재생
            </label>
          </details>
          <details>
            <summary>EQ 및 공간 효과</summary>
            {slider("low", "저음", -12, 12, 1, "dB")}
            {slider("mid", "중음", -12, 12, 1, "dB")}
            {slider("high", "고음", -12, 12, 1, "dB")}
            {slider("highpass", "하이패스", 0, 4000, 10, "Hz")}
            {slider("lowpass", "로우패스", 0, 20000, 50, "Hz")}
            {slider("reverb", "리버브", 0, 100, 1, "%")}
            {slider("delay", "딜레이 · 240ms", 0, 100, 1, "%")}
            <small>0은 끄기 · 잔향은 선택 구간 끝에서 잘립니다.</small>
          </details>
        </aside>
      }
    />
  );
}
