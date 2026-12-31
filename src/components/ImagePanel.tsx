import { useState, useRef, useEffect } from "react";
import {
  effect,
  effects,
  fitOutputSize,
  looks,
  imageDefaults,
  imageValid,
  rasterize,
  type EffectKind,
  type ImageEdit,
} from "../lib/imageEdit";
import { EditorBody, Slider, useEdits, type PanelProps, type Output } from "./AssetEditor";
import { escapeRenpyString } from "../lib/renpyParser";
import { useAssetDockSlots } from "./dock/AssetDockSlots";

function render(img: HTMLImageElement, edit: ImageEdit, preview: boolean, signal?: AbortSignal) {
  const { canvas, scale } = rasterize(img, edit, preview);
  if (!edit.stack.length) return Promise.resolve(canvas);
  const ctx = canvas.getContext("2d")!;
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return new Promise<HTMLCanvasElement>((resolve, reject) => {
    const worker = new Worker(new URL("../lib/imageWorker.ts", import.meta.url), { type: "module" });
    signal?.addEventListener(
      "abort",
      () => {
        worker.terminate();
        reject(new Error("취소"));
      },
      { once: true },
    );
    worker.onmessage = ({ data }) => {
      worker.terminate();
      ctx.putImageData(data, 0, 0);
      resolve(canvas);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("이미지를 처리하지 못했습니다."));
    };
    worker.postMessage({ pixels, edit, scale }, [pixels.data.buffer]);
  });
}

export function ImagePanel(props: PanelProps & { image: HTMLImageElement }) {
  const { image } = props;
  const stageSlot = useAssetDockSlots().asset_stage;
  const w = image.naturalWidth,
    h = image.naturalHeight;
  const { value: e, change, history, gesture } = useEdits({ ...imageDefaults(w, h), ...fitOutputSize(w, h) });
  const shrunk = !imageValid(imageDefaults(w, h));
  const [original, setOriginal] = useState(false),
    [zoom, setZoom] = useState(100);
  const [error, setError] = useState("");
  const [scene, setScene] = useState(/(^|\/)bg[ _-]/i.test(props.asset.rel_path));
  const ref = useRef<HTMLCanvasElement>(null);
  const valid = imageValid(e);
  useEffect(() => {
    if (!stageSlot || (!valid && !original)) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await render(image, original ? imageDefaults(w, h) : e, true, abort.signal);
        if (!ref.current || abort.signal.aborted) return;
        const canvas = ref.current;
        canvas.width = result.width;
        canvas.height = result.height;
        canvas.getContext("2d")!.drawImage(result, 0, 0);
        setError("");
      } catch (err) {
        if (!abort.signal.aborted) setError(String(err));
      }
    }, 45);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [image, e, original, w, h, valid, stageSlot]);
  function resize(patch: Partial<ImageEdit>) {
    const next = { ...e, ...patch };
    const ratio = (w * (100 - next.left - next.right)) / (h * (100 - next.top - next.bottom));
    if (next.linked && ratio > 0 && isFinite(ratio)) {
      const r = next.rotation % 180 ? 1 / ratio : ratio;
      if ("height" in patch) next.width = Math.max(1, Math.round(next.height * r));
      else next.height = Math.max(1, Math.round(next.width / r));
    }
    change(next);
  }
  async function output(): Promise<Output> {
    const canvas = await render(image, e, false);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b?.type === "image/" + e.format ? resolve(b) : reject(new Error("인코딩 실패"))),
        "image/" + e.format,
        0.94,
      ),
    );
    return {
      blob,
      extension: e.format,
      kind: (path) => {
        const image_spec = 'expression "' + escapeRenpyString(path) + '"';
        return scene
          ? { type: "scene", image_spec, transition: null }
          : { type: "show", image_spec, position: null, transition: null };
      },
    };
  }
  return (
    <EditorBody
      {...props}
      gesture={gesture}
      valid={valid && !error}
      output={output}
      extra={
        <>
          <select
            aria-label="삽입 방식"
            value={scene ? "scene" : "show"}
            onChange={(ev) => setScene(ev.target.value === "scene")}
          >
            <option value="scene">배경 · scene</option>
            <option value="show">등장 · show</option>
          </select>
          <select
            aria-label="이미지 형식"
            value={e.format}
            onChange={(ev) => change({ format: ev.target.value })}
          >
            <option value="png">PNG</option>
            <option value="webp">WebP</option>
            <option value="jpeg">JPEG · 흰 배경</option>
          </select>
        </>
      }
      stage={
        <div className="asset-stage">
          <div className="tools">
            {history}
            <button aria-pressed={original} onClick={() => setOriginal(!original)}>
              {original ? "편집본 보기" : "원본 비교"}
            </button>
            <select aria-label="확대" value={zoom} onChange={(ev) => setZoom(+ev.target.value)}>
              {[50, 100, 150, 200, 300].map((z) => (
                <option key={z} value={z}>
                  {z}%
                </option>
              ))}
            </select>
          </div>
          <div className="image-viewport">
            <canvas
              ref={ref}
              style={{
                width:
                  "calc(min(100%, " + 100 * (original ? w / h : e.width / e.height) + "cqh) * " + zoom / 100 + ")",
              }}
              onClick={(ev) => {
                const r = ev.currentTarget.getBoundingClientRect();
                if (!original)
                  change({ cx: (ev.clientX - r.left) / r.width, cy: (ev.clientY - r.top) / r.height });
              }}
            />
          </div>
          <small>
            {error ||
              (!valid
                ? "각 변 1~8192px, 총 16메가픽셀 이내로 조절하세요."
                : original
                  ? "원본 · " + w + " × " + h
                  : e.width +
                    " × " +
                    e.height +
                    " · 클릭하여 줌·왜곡 중심 지정 (" +
                    Math.round(e.cx * 100) +
                    "%, " +
                    Math.round(e.cy * 100) +
                    "%)")}
          </small>
          {shrunk && !original && (
            <small>
              원본 {w} × {h}이 출력 한도(각 변 8192px, 16메가픽셀)를 넘어 줄인 크기로 시작합니다.
            </small>
          )}
        </div>
      }
      inspector={
        <aside>
          <strong>크기 및 방향</strong>
          <div className="tools">
            {(["width", "height"] as const).map((k) => (
              <input
                type="number"
                aria-label={k === "width" ? "너비" : "높이"}
                key={k}
                min={1}
                max={8192}
                value={e[k] || ""}
                onChange={(ev) => resize({ [k]: +ev.target.value })}
              />
            ))}
            <label>
              <input type="checkbox" checked={e.linked} onChange={() => resize({ linked: !e.linked })} /> 비율
            </label>
          </div>
          <div className="tools">
            <button
              onClick={() => change({ rotation: (e.rotation + 90) % 360, width: e.height, height: e.width })}
            >
              ↻ 90°
            </button>
            <button aria-pressed={e.flip} onClick={() => change({ flip: !e.flip })}>
              좌우 반전
            </button>
          </div>
          <details>
            <summary>원본 가장자리 자르기</summary>
            {(["left", "right", "top", "bottom"] as const).map((k, i) => (
              <Slider
                key={k}
                label={["왼쪽", "오른쪽", "위", "아래"][i]}
                value={e[k]}
                min={0}
                max={99 - e[({ left: "right", right: "left", top: "bottom", bottom: "top" } as const)[k]]}
                unit="%"
                onChange={(v) => resize({ [k]: v })}
              />
            ))}
          </details>
          <strong>장면 프리셋</strong>
          <div className="looks">
            {Object.keys(looks).map((name) => (
              <button
                key={name}
                title="효과 목록 교체"
                onClick={() => {
                  setOriginal(false);
                  change({ stack: looks[name] });
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <select
            aria-label="효과 추가"
            value=""
            onChange={(ev) => {
              setOriginal(false);
              change({ stack: [...e.stack, effect(ev.target.value as EffectKind)] });
            }}
          >
            <option disabled value="">
              ＋ 효과 추가
            </option>
            {Object.entries(effects).map(([kind, [name]]) => (
              <option key={kind} value={kind}>
                {name}
              </option>
            ))}
          </select>
          {e.stack.map((f, i) => {
            const [name, min, max] = effects[f.kind];
            const patch = (delta: Partial<typeof f>) =>
              change({ stack: e.stack.map((v, n) => (i === n ? { ...v, ...delta } : v)) });
            function move(j: number) {
              const stack = e.stack.slice();
              [stack[i], stack[j]] = [stack[j], stack[i]];
              change({ stack });
            }
            return (
              <div className="fx" key={i + f.kind}>
                <div className="tools">
                  <label>
                    <input
                      type="checkbox"
                      checked={f.enabled}
                      onChange={() => patch({ enabled: !f.enabled })}
                    />{" "}
                    {name}
                  </label>
                  <button title="앞으로" disabled={!i} onClick={() => move(i - 1)}>
                    ↑
                  </button>
                  <button title="뒤로" disabled={i === e.stack.length - 1} onClick={() => move(i + 1)}>
                    ↓
                  </button>
                  <button title="삭제" onClick={() => change({ stack: e.stack.filter((_, n) => i !== n) })}>
                    ×
                  </button>
                </div>
                <Slider
                  label={name + " 강도"}
                  min={min}
                  max={max}
                  value={f.amount}
                  onChange={(amount) => patch({ amount })}
                />
                {f.kind === "motion" && (
                  <Slider
                    label="각도"
                    min={0}
                    max={180}
                    value={f.angle}
                    onChange={(angle) => patch({ angle })}
                  />
                )}
              </div>
            );
          })}
        </aside>
      }
    />
  );
}
