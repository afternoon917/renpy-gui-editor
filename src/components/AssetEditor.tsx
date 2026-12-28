import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { assetUrl, isTauri } from "../lib/api";
import { useEditorStore } from "../store/editorStore";
import type { BlockKind } from "../lib/types";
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
  close: () => void;
  onDirty: (value: boolean) => void;
}
export function AssetEditor({ asset, close }: { asset: EditableAsset; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [audio, setAudio] = useState<AudioBuffer>();
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const blockWindowShortcuts = (ev: KeyboardEvent) => {
      if (el.open) ev.stopPropagation();
    };
    document.addEventListener("keydown", blockWindowShortcuts);
    const abort = new AbortController();
    async function open() {
      const url = assetUrl(asset.abs_path);
      if (!url) throw new Error("경로 없음");
      if (asset.kind === "image") {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = url;
        await img.decode();
        if (!abort.signal.aborted) setImage(img);
      } else {
        const res = await fetch(url, { signal: abort.signal });
        if (!res.ok) throw new Error("파일 읽기 실패");
        const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await res.arrayBuffer());
        if (!abort.signal.aborted) setAudio(buffer);
      }
    }
    open().catch((e) => {
      if (!abort.signal.aborted) setError("에셋을 열 수 없습니다. " + String(e));
    });
    return () => {
      document.removeEventListener("keydown", blockWindowShortcuts);
      abort.abort();
      el.close();
    };
  }, [asset]);
  function dismiss() {
    if (dialog.current?.querySelector("[aria-busy=true]")) return;
    if (!dirty || window.confirm("저장하지 않은 편집 내용을 버리고 닫을까요?")) close();
  }
  const props = { asset, onDirty: setDirty, close };
  return createPortal(
    <dialog
      className={"asset-modal" + (full ? " full" : "")}
      ref={dialog}
      aria-label="에셋 편집"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        e.nativeEvent.stopPropagation();
        const key = e.key.toLowerCase();
        if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === "z" || key === "y" || (key === "s" && !e.shiftKey))) {
          if (e.target instanceof HTMLInputElement && e.target.type === "number" && key !== "s") return;
          e.preventDefault();
          const action = key === "s" ? "save" : key === "y" || e.shiftKey ? "redo" : "undo";
          dialog.current?.querySelector<HTMLButtonElement>("[data-edit=" + action + "]")?.click();
        }
      }}
    >
      <header>
        <strong>{asset.kind === "image" ? "이미지 보정" : "오디오 편집"}</strong>
        <span className="path">{asset.rel_path}</span>
        <button onClick={() => setFull(!full)}>{full ? "창 모드" : "전체 화면"}</button>
        <button onClick={dismiss}>닫기</button>
      </header>
      {image ? (
        <ImagePanel {...props} image={image} />
      ) : audio ? (
        <AudioPanel {...props} audio={audio} />
      ) : (
        <p role="status">{error || "에셋을 읽는 중…"}</p>
      )}
    </dialog>,
    document.body,
  );
}

export function useEdits<T>(initial: T, onDirty: PanelProps["onDirty"]) {
  const [list, setList] = useState([initial]),
    [pos, setPos] = useState(0);
  const drag = useRef<null | boolean>(null);
  const value = list[pos];
  const original = useRef(initial);
  useEffect(() => onDirty(JSON.stringify(value) !== JSON.stringify(original.current)), [onDirty, value]);
  function change(patch: Partial<T>) {
    const replace = drag.current === true;
    const next = [...list.slice(0, pos + (replace ? 0 : 1)), { ...value, ...patch }].slice(-51);
    setList(next);
    setPos(next.length - 1);
    if (drag.current !== null) drag.current = true;
  }
  const gesture = {
    onPointerDownCapture: () => {
      drag.current = false;
    },
    onPointerUpCapture: () => {
      drag.current = null;
    },
    onPointerCancelCapture: () => {
      drag.current = null;
    },
    onKeyDownCapture: () => {
      drag.current = null;
    },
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
  close,
  children,
  valid,
  output,
  original,
  extra,
}: PanelProps & {
  children: ReactNode;
  valid: boolean;
  output: () => Promise<Output>;
  original?: () => Output;
  extra?: ReactNode;
}) {
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const active = useEditorStore((s) => s.activeFile);
  const project = useEditorStore((s) => s.projectIndex?.root_path);
  async function save(mode: "save" | "insert" | "original") {
    setBusy(true);
    setErr("");
    let saved = "";
    try {
      const out = mode === "original" ? original!() : await output();
      const store = useEditorStore.getState();
      if (!project || project !== store.projectIndex?.root_path || active !== store.activeFile)
        throw new Error("프로젝트가 변경되었습니다.");
      if (out.blob) {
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
      close();
    } catch (e) {
      setErr((saved ? saved + " 저장됨 · " : "") + String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="asset-body" disabled={busy} aria-busy={busy}>
      {children}
      {err && <div role="alert">{err}</div>}
      <footer>
        {extra}
        <small>{busy ? "처리 중…" : isTauri() ? "원본 유지" : "브라우저 세션에만 저장"}</small>
        {original && (
          <button disabled={!valid || !active} onClick={() => void save("original")}>
            원본 경로 삽입
          </button>
        )}
        <button data-edit="save" disabled={!valid} onClick={() => void save("save")}>
          사본 저장
        </button>
        <button className="primary" disabled={!valid || !active} onClick={() => void save("insert")}>
          사본 저장 후 삽입
        </button>
      </footer>
    </fieldset>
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
