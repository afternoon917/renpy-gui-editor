import { useState, useRef, type CSSProperties } from "react";
import { useEditorStore } from "../store/editorStore";
import {
  useBench,
  openMedia,
  chooseDraft,
  nameDraft,
  deleteDraft,
  updateDraft,
  appliedLabel,
} from "../store/workbench";
import { GuiDesignerView } from "./GuiDesignerView";
import { GuiDialog } from "./GuiDialogs";
import { AssetEditor } from "./AssetEditor";
import { MenuButton } from "./ui/MenuButton";
import { isTauri, assetUrl } from "../lib/api";
import { RENPY_ASSET_MIME } from "./AssetSidebar";
import { SilkIcon } from "./SilkIcon";
import "./workspace.css";

function useLayoutPreference<T>(key: string, initial: T) {
  const id = "studio:assets:" + key;
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(id) ?? "null") ?? initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (v: T) => {
      set(v);
      try {
        localStorage.setItem(id, JSON.stringify(v));
      } catch {
        /* optional */
      }
    },
  ] as const;
}
function Divider({
  side,
  value,
  onChange,
}: {
  side: "left" | "right";
  value: number;
  onChange: (w: number) => void;
}) {
  const start = useRef(0);
  const clamp = (v: number) => onChange(Math.min(430, Math.max(side === "left" ? 176 : 252, v)));
  const sign = side === "left" ? 1 : -1;
  return (
    <div
      role="separator"
      aria-label={side === "left" ? "목록 너비" : "속성 너비"}
      aria-orientation="vertical"
      tabIndex={0}
      className="aw-divider"
      onPointerDown={(e) => {
        start.current = value - e.clientX * sign;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) clamp(start.current + e.clientX * sign);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight")
          clamp(value + sign * (e.key === "ArrowLeft" ? -10 : 10));
      }}
    />
  );
}
export function AssetWorkspace() {
  const { projectIndex: p, importProjectAssets, runtimeCaps } = useEditorStore();
  const w = useBench();
  const [left, toggle] = useLayoutPreference(
    "tree",
    !runtimeCaps.is_mobile && !matchMedia("(pointer: coarse)").matches,
  );
  const [right, inspect] = useLayoutPreference("props", true);
  const [lw, setLeft] = useLayoutPreference("left", 222);
  const [rw, setRight] = useLayoutPreference("right", 288);
  const [q, search] = useState("");
  const [link, relink] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [tools, host] = useState<HTMLDivElement | null>(null);
  const current = w.current;
  const data = current?.data;
  const gui = data?.kind === "gui";
  const designs = w.docs.filter((d) => d.data.kind === "gui");
  const matches = (s: string) => s.toLowerCase().includes(q.toLowerCase().trim());
  const message = w.error && (
    <div role="alert" className="aw-error">
      {w.error}
      <button onClick={() => useBench.setState({ error: "" })}>닫기</button>
    </div>
  );
  if (!p || !current || !data || !w.ready || p.root_path !== w.root)
    return (
      <div className="m-auto">{message || (!p ? "프로젝트를 먼저 여세요." : "작업본을 불러오는 중…")}</div>
    );
  const files = (kind: "image" | "audio") => (kind === "image" ? p.images : p.audio);
  const source = gui ? undefined : files(data.kind).find((f) => f.rel_path === data.path);
  const mode = (rename: "new" | "rename" | "duplicate") => {
    useBench.setState({ rename, error: "" });
  };
  const mediaSource =
    !gui && source ? { kind: data.kind, abs_path: source.abs_path, rel_path: source.rel_path } : null;
  return (
    <div
      className="aw"
      style={{ "--aw-left": lw + "px", "--aw-right": rw + "px" } as CSSProperties}
      data-props={right}
    >
      {w.rename && (
        <GuiDialog
          title={w.rename === "new" ? "새 시안" : w.rename === "rename" ? "이름 변경" : "다른 이름으로 저장"}
          busy={w.busy}
          close={() => useBench.setState({ rename: null, error: "" })}
        >
          <form
            className="p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void nameDraft(String(new FormData(e.currentTarget).get("name")));
            }}
          >
            <input
              name="name"
              aria-label="시안 이름"
              required
              pattern=".*\S.*"
              maxLength={80}
              autoFocus
              placeholder="시안 이름"
              defaultValue={
                w.rename === "new" ? "" : current.name + (w.rename === "duplicate" ? " 사본" : "")
              }
            />
            <button disabled={w.busy} className="win98-btn-compact win98-btn-primary">
              저장
            </button>
          </form>
          {message}
        </GuiDialog>
      )}
      {link && !gui && (
        <GuiDialog title="원본 다시 연결" close={() => relink(false)}>
          <div className="overflow-auto p-3">
            {files(data.kind).map((f) => (
              <button
                key={f.rel_path}
                className="block p-2 ui-row-hover"
                onClick={() => {
                  if (data.path === f.rel_path) {
                    relink(false);
                    return;
                  }
                  if (
                    w.docs.some(
                      (x) => x.id !== current.id && x.data.kind === data.kind && x.data.path === f.rel_path,
                    )
                  ) {
                    window.alert("이미 편집 설정이 있는 파일입니다.");
                    return;
                  }
                  updateDraft({ ...data, path: f.rel_path, fingerprint: undefined });
                  relink(false);
                }}
              >
                {f.rel_path}
              </button>
            ))}
          </div>
        </GuiDialog>
      )}
      {!w.rename && message}
      <div className="aw-bar">
        <button aria-expanded={left} className="win98-btn-compact" onClick={() => toggle(!left)}>
          <SilkIcon name="folder" size={14} />
          목록
        </button>
        <MenuButton
          label={gui ? current.name : "시안 열기"}
          ariaLabel="시안 관리"
          items={[
            { id: "new", label: "새 시안…", onSelect: () => mode("new") },
            ...(gui
              ? [
                  {
                    id: "duplicate",
                    label: "다른 이름으로 저장…",
                    shortcut: "Ctrl+Shift+S",
                    onSelect: () => mode("duplicate"),
                  },
                  { id: "rename", label: "이름 변경…", onSelect: () => mode("rename") },
                  {
                    id: "delete",
                    label: "시안 삭제…",
                    disabled: designs.length < 2,
                    onSelect: () => void deleteDraft(),
                  },
                ]
              : []),
            { type: "separator" },
            ...designs.map((d) => ({
              id: d.id,
              label: d.name,
              checked: d.id === current.id,
              onSelect: () => void chooseDraft(d),
            })),
          ]}
        />
        {!gui && (
          <strong className="truncate max-w-[24vw]" title={data.path}>
            {data.path}
          </strong>
        )}
        <span role="status" className="ui-muted">
          {w.busy ? "저장 중…" : w.dirty ? "수정 중" : w.savedAt ? "✓ 저장됨" : gui ? "기본 시안" : "원본"} ·{" "}
          {gui ? appliedLabel(w) : "원본 보호"}
          {!isTauri() ? " · 이 브라우저" : ""}
        </span>
        {gui ? (
          <div className="flex gap-1">
            {["탐색", "편집"].map((m, i) => (
              <button
                key={m}
                className="win98-btn-compact"
                aria-pressed={w.editing === !!i}
                onClick={() => useBench.setState({ editing: !!i })}
              >
                {m}
              </button>
            ))}
          </div>
        ) : (
          <button className="win98-btn-compact" onClick={() => relink(true)}>
            원본 다시 연결
          </button>
        )}
        <div ref={host} className="flex ml-auto items-center gap-1" />
        <button className="win98-btn-compact" aria-expanded={right} onClick={() => inspect(!right)}>
          속성 {right ? "접기" : "열기"}
        </button>
      </div>
      <div className="flex flex-1 min-h-0 relative">
        {left && (
          <>
            <div className="aw-list">
              <div className="flex items-center gap-1 p-2">
                <input
                  type="search"
                  aria-label="에셋 검색"
                  placeholder="에셋 검색…"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                  className="min-w-0 flex-1"
                />
                <MenuButton
                  label="+"
                  ariaLabel="에셋 추가"
                  items={[
                    { id: "design", label: "새 시안…", onSelect: () => mode("new") },
                    ...(["image", "audio"] as const).map((kind) => ({
                      id: kind,
                      label: kind === "image" ? "이미지 가져오기…" : "오디오 가져오기…",
                      onSelect: () => {
                        if (isTauri() && runtimeCaps.can_pick_directory) {
                          void importProjectAssets(kind, kind === "image" ? "images" : "audio");
                          return;
                        }
                        const el = input.current!;
                        el.dataset.kind = kind;
                        el.accept = kind + "/*";
                        el.click();
                      },
                    })),
                  ]}
                />
                <input
                  hidden
                  type="file"
                  ref={input}
                  multiple
                  onChange={(e) => {
                    const kind = e.target.dataset.kind === "image" ? "image" : "audio";
                    const items = Array.from(e.target.files ?? []);
                    if (items.length)
                      void importProjectAssets(kind, kind === "image" ? "images" : "audio", items);
                    e.target.value = "";
                  }}
                />
              </div>
              <div className="overflow-auto">
                <details open>
                  <summary>GUI 시안 · {designs.length}</summary>
                  {designs
                    .filter((d) => matches(d.name))
                    .map((d) => (
                      <button
                        key={d.id}
                        aria-pressed={current.id === d.id}
                        onClick={() => {
                          void chooseDraft(d);
                          if (innerWidth < 901) toggle(false);
                        }}
                      >
                        <span
                          className="aw-swatch"
                          style={{
                            background: d.data.kind === "gui" ? d.data.spec.palette.accent : undefined,
                          }}
                        />
                        {d.name}
                      </button>
                    ))}
                </details>
                {(["image", "audio"] as const).map((kind) => (
                  <details key={kind} open>
                    <summary>
                      {kind === "image" ? "이미지" : "오디오"} · {files(kind).length}
                    </summary>
                    {w.docs
                      .filter(
                        (d) =>
                          d.data.kind === kind &&
                          !files(kind).some((f) => d.data.kind !== "gui" && f.rel_path === d.data.path),
                      )
                      .map((d) => (
                        <button
                          key={d.id}
                          onClick={() => {
                            void chooseDraft(d);
                            if (innerWidth < 901) toggle(false);
                          }}
                        >
                          ⚠ {d.name}
                        </button>
                      ))}
                    {files(kind)
                      .filter((f) => matches(f.rel_path))
                      .map((f) => (
                        <button
                          key={f.rel_path}
                          draggable
                          onDragStart={(e) => {
                            const payload =
                              "spec" in f
                                ? { kind: "image", spec: f.spec, relPath: f.rel_path, isBg: f.tag === "bg" }
                                : { kind: "audio", name: f.name, relPath: f.rel_path };
                            e.dataTransfer.setData(RENPY_ASSET_MIME, JSON.stringify(payload));
                            e.dataTransfer.effectAllowed = "copy";
                          }}
                          aria-pressed={data.kind === kind && data.path === f.rel_path}
                          title={f.rel_path}
                          onClick={() => {
                            void openMedia(kind, f.rel_path);
                            if (innerWidth < 901) toggle(false);
                          }}
                        >
                          {kind === "image" ? (
                            <img loading="lazy" src={assetUrl(f.abs_path) ?? undefined} alt="" />
                          ) : (
                            <SilkIcon name="sound" size={15} />
                          )}
                          <span className="truncate">{f.rel_path.split("/").pop()}</span>
                          {w.docs.some((d) => d.data.kind === kind && d.data.path === f.rel_path) && (
                            <small>보정</small>
                          )}
                        </button>
                      ))}
                  </details>
                ))}
              </div>
            </div>
            <Divider side="left" value={lw} onChange={setLeft} />
          </>
        )}
        <div className="aw-work">
          {gui ? (
            <GuiDesignerView key={current.id} tools={tools} inspectOpen={right} setInspectOpen={inspect} />
          ) : mediaSource ? (
            <AssetEditor
              key={current.id + mediaSource.rel_path + mediaSource.abs_path.slice(-48)}
              asset={mediaSource}
            />
          ) : (
            <div className="m-auto">원본을 찾지 못했습니다. 위에서 원본을 다시 연결하세요.</div>
          )}
          {right && <Divider side="right" value={rw} onChange={setRight} />}
        </div>
      </div>
    </div>
  );
}
