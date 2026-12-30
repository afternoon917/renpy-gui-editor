import { type HTMLAttributes, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBench, setMediaHistory, updateDraft } from "../store/workbench";
import type { ImageEdit } from "../lib/imageEdit";
import type { AudioEditSpec } from "../lib/assetEdit";
import { assetUrl, isTauri } from "../lib/api";
import { useEditorStore } from "../store/editorStore";
import type { BlockKind } from "../lib/types";
import { useAssetDockSlots } from "./dock/AssetDockSlots";
import { ImagePanel } from "./ImagePanel";
import { AudioPanel } from "./AudioPanel";
import "./assetEditor.css";

export type EditableAsset = { kind: "audio" | "image"; abs_path: string; rel_path: string };
export interface Output {
  blob?: Blob;
  extension?: string;
  kind?: (path: string) => BlockKind;
}
export interface PanelProps {
  asset: EditableAsset;
  stageHidden?: boolean;
}
export function AssetEditor({
  asset,
  stageHidden = false,
}: {
  asset: EditableAsset;
  stageHidden?: boolean;
}) {
  const slots = useAssetDockSlots();
  const [image, setImage] = useState<HTMLImageElement>();
  const [audio, setAudio] = useState<AudioBuffer>();
  const [error, setError] = useState("");
  const [mismatch, warn] = useState(false);
  const [fingerprint, mark] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    async function open() {
      const url = assetUrl(asset.abs_path);
      if (!url) throw new Error("경로 없음");
      const res = await fetch(url, { signal: abort.signal });
      if (!res.ok) throw Error("파일을 열 수 없습니다.");
      const blob = await res.blob();
      const bytes = await blob.arrayBuffer();
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join("-");
      if (abort.signal.aborted) return;
      const doc = useBench.getState().current?.data;
      if (doc && doc.kind !== "gui") {
        warn(!!doc.fingerprint && doc.fingerprint !== digest);
        if (!doc.fingerprint) {
          const item = useBench.getState().current!;
          useBench.setState({ current: { ...item, data: { ...doc, fingerprint: digest } } });
        }
        mark(digest);
      }
      if (asset.kind === "image") {
        const img = new Image();
        const objectURL = URL.createObjectURL(blob);
        try {
          img.src = objectURL;
          await img.decode();
          if (!abort.signal.aborted) setImage(img);
        } finally {
          URL.revokeObjectURL(objectURL);
        }
      } else {
        const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes);
        if (!abort.signal.aborted) setAudio(buffer);
      }
    }
    open().catch((e) => {
      if (!abort.signal.aborted) setError("에셋을 열 수 없습니다. " + String(e));
    });
    return () => abort.abort();
  }, [asset.abs_path]);

  if (!mismatch && image) {
    return <ImagePanel asset={asset} image={image} stageHidden={stageHidden} />;
  }
  if (!mismatch && audio) {
    return <AudioPanel asset={asset} audio={audio} stageHidden={stageHidden} />;
  }

  return (
    <>
      {slots.asset_stage &&
        createPortal(
          <div className={`asset-modal flex-1 h-full min-h-0 flex flex-col ${stageHidden ? "hidden" : ""}`}>
            {mismatch ? (
              <div className="m-auto p-4 text-center space-y-2">
                <div>원본 파일이 변경되었습니다. 구간과 크기를 다시 확인하세요.</div>
                <button
                  onClick={() => {
                    const data = useBench.getState().current?.data;
                    if (data && data.kind !== "gui") updateDraft({ ...data, fingerprint });
                    warn(false);
                  }}
                >
                  이 파일에 보정 설정 연결
                </button>
              </div>
            ) : (
              <p role="status" className="m-auto p-4">
                {error || "에셋을 읽는 중…"}
              </p>
            )}
          </div>,
          slots.asset_stage,
        )}
      {slots.asset_inspector &&
        createPortal(
          <div className="asset-modal flex-1 h-full min-h-0 flex flex-col">
            <aside className="m-auto text-center">
              <small>{error || (mismatch ? "원본 연결 확인 필요" : "에셋을 준비하는 중…")}</small>
            </aside>
          </div>,
          slots.asset_inspector,
        )}
    </>
  );
}

export function useEdits<T extends ImageEdit | AudioEditSpec>(initial: T) {
  const data = useBench.getState().current?.data;
  const [list, setList] = useState<T[]>(() => [
    data && data.kind !== "gui" && data.settings ? ({ ...initial, ...data.settings } as T) : initial,
  ]);
  const [pos, setPos] = useState(0);
  const drag = useRef<null | boolean>(null);
  const value = list[pos];
  const original = useRef(initial);
  const isDefaultValue = JSON.stringify(value) === JSON.stringify(original.current);

  useEffect(() => {
    const { current } = useBench.getState();
    if (!current || current.data.kind === "gui") return;
    if (!current.data.settings) {
      const loaded = { ...current, data: { ...current.data, settings: value } };
      useBench.setState({ current: loaded });
    } else if (JSON.stringify(current.data.settings) !== JSON.stringify(value)) {
      updateDraft({ ...current.data, settings: value }, isDefaultValue);
    }
  }, [value, isDefaultValue]);

  useEffect(() => {
    setMediaHistory({
      canUndo: pos > 0,
      canRedo: pos < list.length - 1,
      undo: () => setPos((p) => Math.max(0, p - 1)),
      redo: () => setPos((p) => Math.min(list.length - 1, p + 1)),
    });
    return () => setMediaHistory(null);
  }, [pos, list.length]);

  function change(patch: Partial<T>) {
    const replace = drag.current === true;
    const next = [...list.slice(0, pos + (replace ? 0 : 1)), { ...value, ...patch }].slice(-51);
    setList(next);
    setPos(next.length - 1);
    if (drag.current !== null) drag.current = true;
  }
  const clearDrag = () => {
    drag.current = null;
  };
  const gesture = {
    onPointerDownCapture: () => {
      drag.current = false;
      window.addEventListener("pointerup", clearDrag, { once: true });
      window.addEventListener("pointercancel", clearDrag, { once: true });
    },
    onPointerUpCapture: clearDrag,
    onPointerCancelCapture: clearDrag,
    onKeyDownCapture: clearDrag,
  };
  const history = (
    <>
      <button data-edit="undo" disabled={!pos} onClick={() => setPos(pos - 1)}>
        ↶ 취소
      </button>
      <button data-edit="redo" disabled={pos === list.length - 1} onClick={() => setPos(pos + 1)}>
        ↷ 다시
      </button>
      <button onClick={() => change(original.current)}>초기화</button>
    </>
  );
  return { value, change, history, gesture };
}

export function EditorBody({
  asset,
  stage,
  inspector,
  gesture,
  stageHidden = false,
  valid,
  output,
  original,
  extra,
}: PanelProps & {
  stage: ReactNode;
  inspector: ReactNode;
  gesture?: HTMLAttributes<HTMLElement>;
  stageHidden?: boolean;
  valid: boolean;
  output: () => Promise<Output>;
  original?: () => Output;
  extra?: ReactNode;
}) {
  const slots = useAssetDockSlots();
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const [copy, setCopy] = useState<{ path: string; out: Output; url: string } | null>(null);
  const savedCopy = useBench((s) => s.savedCopy);
  useEffect(
    () => () => {
      if (copy) URL.revokeObjectURL(copy.url);
    },
    [copy],
  );
  const active = useEditorStore((s) => s.activeFile);
  const project = useEditorStore((s) => s.projectIndex?.root_path);
  async function save(mode: "save" | "insert" | "original") {
    if (useBench.getState().busy) return;
    setBusy(true);
    useBench.setState({ busy: true });
    setErr("");
    let saved = "";
    try {
      const out = mode === "original" ? original!() : mode === "insert" ? copy!.out : await output();
      const store = useEditorStore.getState();
      if (!project || project !== store.projectIndex?.root_path || active !== store.activeFile)
        throw new Error("프로젝트가 변경되었습니다.");
      if (mode === "insert") saved = copy!.path;
      if (mode === "save" && out.blob) {
        const name =
          asset.rel_path
            .split("/")
            .pop()!
            .replace(/\.[^.]+$/, "") +
          "_edit." +
          out.extension;
        const dir =
          asset.rel_path.split("/").slice(0, -1).join("/") || (asset.kind === "image" ? "images" : "audio");
        const file = new File([out.blob], name, { type: out.blob.type });
        const paths = await store.importAssetCopies(asset.kind, dir, [file]);
        if (!paths.length) throw new Error("사본 저장 실패");
        saved = paths[0];
        setCopy({ path: saved, out, url: URL.createObjectURL(out.blob) });
        useBench.setState({ savedCopy: saved });
      }
      if (mode !== "save" && out.kind) {
        const current = useEditorStore.getState();
        if (current.activeFile !== active || current.projectIndex?.root_path !== project)
          throw new Error("열린 파일이 변경되었습니다.");
        const line = current.cursorLine;
        const block = current.blocks.find((b) => line >= b.start_line && line <= b.end_line);
        const ok = await current.applyEdit(
          {
            op: "insert_kind_after",
            after_line: line,
            indent: block?.indent ?? 4,
            kind: out.kind(saved || asset.rel_path),
          },
          line + 1,
        );
        if (!ok) throw new Error("스크립트 삽입 실패");
      }
      if (mode !== "save") useEditorStore.getState().setWorkspace("editor");
    } catch (e) {
      setErr((saved ? saved + " 저장됨 · " : "") + String(e));
    } finally {
      setBusy(false);
      useBench.setState({ busy: false });
    }
  }
  return (
    <>
      {slots.asset_stage &&
        createPortal(
          <div className={`asset-modal flex-1 h-full min-h-0 flex flex-col ${stageHidden ? "hidden" : ""}`}>
            <fieldset className="asset-body" disabled={busy} aria-busy={busy} {...gesture}>
              {stage}
              {err && <div role="alert">{err}</div>}
              <footer>
                {extra}
                <small>{busy ? "처리 중…" : isTauri() ? "원본 유지" : "사본은 브라우저 세션에만 유지"}</small>
                {copy && savedCopy === copy.path && (
                  <>
                    <span className="truncate max-w-[220px]" title={copy.path}>
                      {copy.path}
                    </span>
                    {asset.kind === "image" ? (
                      <img src={copy.url} className="h-12" alt="사본" />
                    ) : (
                      <audio controls src={copy.url} style={{ width: 210, height: 34 }} />
                    )}
                    <button disabled={!active} onClick={() => void save("insert")}>
                      사본 삽입
                    </button>
                  </>
                )}
                {original && (
                  <button disabled={!valid || !active} onClick={() => void save("original")}>
                    원본 경로 삽입
                  </button>
                )}
                <button className="primary" disabled={!valid} onClick={() => void save("save")}>
                  사본 만들기
                </button>
              </footer>
            </fieldset>
          </div>,
          slots.asset_stage,
        )}
      {slots.asset_inspector &&
        createPortal(
          <div className="asset-modal flex-1 h-full min-h-0 flex flex-col">
            <fieldset className="asset-body" disabled={busy} aria-busy={busy} {...gesture}>
              {inspector}
            </fieldset>
          </div>,
          slots.asset_inspector,
        )}
    </>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (n: number) => void;
}) {
  return (
    <label className="asset-slider">
      {label}
      <output>
        {Number(value.toFixed(3))}
        {unit}
      </output>
      <input
        aria-label={label}
        type="range"
        {...{ min, max, value, step }}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
    </label>
  );
}
