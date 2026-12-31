import "./guiDialogs.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BUILTIN_GUI_PRESETS, switchGuiPreset } from "../lib/guiDesign";
import {
  deletePreset,
  listPresets,
  personalDesign,
  savePreset,
  type PersonalPreset,
} from "../lib/guiLibrary";
import type { GuiThemeSpec } from "../lib/types";
import { computeSurfaceStyle } from "./GuiStagePreview";

export function GuiDialog({
  title,
  children,
  close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="gui-dialog"
      ref={ref}
      aria-label={title}
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") e.preventDefault();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <strong>{title}</strong>
        <button type="button" className="win98-btn-compact" disabled={busy} onClick={close}>
          닫기
        </button>
      </header>
      {children}
    </dialog>
  );
}

function DesignCard({
  spec: p,
  name,
  choose,
  selected,
}: {
  spec: GuiThemeSpec;
  name: string;
  choose: () => void;
  selected: boolean;
}) {
  return (
    <button
      type="button"
      className="gui-design-card"
      aria-label={name}
      aria-pressed={selected}
      onClick={choose}
    >
      <span
        aria-hidden
        className="relative block overflow-hidden rounded-sm mb-1"
        style={{
          aspectRatio: "2 / 1",
          background: `linear-gradient(160deg, ${p.palette.muted}, ${p.palette.hoverMuted} 62%, ${p.palette.accent})`,
        }}
      >
        <span
          className="absolute inset-x-2 bottom-2 flex items-center justify-center"
          style={{
            ...computeSurfaceStyle(
              p,
              "textbox",
              p.textbox.background,
              p.textbox.borderWidth,
              p.textbox.borderStyle,
              p.textbox.borderColor,
              p.textbox.borderRadius,
              { ...p.textbox.shadow, enabled: false },
              p.textbox.pattern,
              0.3,
            ),
            height: "44%",
            color: p.palette.text,
            fontSize: 11,
          }}
        >
          <span
            className="absolute left-2 -top-2 px-1 rounded-sm"
            style={{ background: p.namebox.background.color, color: p.namebox.color }}
          >
            하린
          </span>
          여름의 뒷면
        </span>
      </span>
      <strong>{name}</strong>
    </button>
  );
}

type Selection = { kind: "builtin"; spec: GuiThemeSpec } | { kind: "personal"; preset: PersonalPreset };
export function GuiPresets({
  current,
  css,
  close,
  useDesign,
}: {
  current: GuiThemeSpec;
  css: string;
  close: () => void;
  useDesign: (spec: GuiThemeSpec, css?: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [list, setList] = useState<PersonalPreset[]>([]);
  const [name, setName] = useState("");
  const [selection, select] = useState<Selection | null>(null);
  const [pending, confirm] = useState<"delete" | "replace" | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const key = name.trim().normalize("NFC");
  const personal = selection?.kind === "personal" ? selection.preset : null;
  useEffect(() => {
    let live = true;
    listPresets()
      .then((items) => {
        if (live) setList(items);
      })
      .catch(() => {
        if (live) setMessage("내 프리셋을 읽지 못했습니다. 기기의 저장 권한을 확인하세요.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  function choose(s: Selection) {
    select(s);
    confirm(null);
    setMessage("");
  }
  async function save() {
    if (!key || busy || loading) return;
    if (list.some((item) => item.name === key) && pending !== "replace") {
      setMessage("");
      confirm("replace");
      return;
    }
    setBusy(true);
    try {
      const item = { name: key, spec: current, css, updated: Date.now() };
      await savePreset(item, pending === "replace");
      setList((old) => [item, ...old.filter((i) => i.name !== key)]);
      choose({ kind: "personal", preset: item });
      setName("");
      setMessage("현재 디자인을 이 기기에 저장했습니다.");
    } catch {
      setMessage("저장하지 못했습니다. 이름과 기기의 남은 저장 공간을 확인하세요.");
    } finally {
      setBusy(false);
      confirm(null);
    }
  }
  async function remove() {
    if (!personal || busy) return;
    setBusy(true);
    try {
      await deletePreset(personal.name);
      setList((old) => old.filter((i) => i.name !== personal.name));
      select(null);
      setMessage("내 프리셋에서 삭제했습니다.");
    } catch {
      setMessage("삭제하지 못했습니다. 다시 시도하세요.");
    } finally {
      setBusy(false);
      confirm(null);
    }
  }
  function load() {
    if (!selection) return;
    if (selection.kind === "personal") {
      const { preset } = selection;
      // 치수를 환산했다면 저장된 CSS는 이전 해상도 기준이라 새로 만듭니다.
      const sameSize = preset.spec.resolution.height === current.resolution.height;
      useDesign(personalDesign(preset, current), sameSize ? preset.css : undefined);
    }
    else useDesign(switchGuiPreset(current, selection.spec.presetId));
    close();
  }
  return (
    <GuiDialog title="디자인 프리셋" close={close} busy={busy}>
      <fieldset disabled={busy} className="gui-preset-body">
        <h3>내 프리셋</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) void save();
          }}
        >
          <input
            aria-label="프리셋 이름"
            placeholder="새 프리셋 이름"
            maxLength={60}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              confirm(null);
              setMessage("");
            }}
          />
          <button className="win98-btn-compact" disabled={!key || loading}>
            현재 디자인 저장
          </button>
        </form>
        <p className="ui-muted">
          이 기기의 다른 프로젝트에서도 사용할 수 있습니다. 글꼴 파일은 프로젝트에 따로 추가하세요.
        </p>
        {list.length > 0 && (
          <div className="gui-card-grid">
            {list.map((p) => (
              <DesignCard
                key={p.name}
                name={p.name}
                spec={p.spec}
                selected={p.name === personal?.name}
                choose={() => choose({ kind: "personal", preset: p })}
              />
            ))}
          </div>
        )}
        <h3>기본 프리셋</h3>
        <div className="gui-card-grid">
          {BUILTIN_GUI_PRESETS.map((p) => (
            <DesignCard
              key={p.presetId}
              name={p.name}
              spec={p}
              selected={selection?.kind === "builtin" && selection.spec === p}
              choose={() => choose({ kind: "builtin", spec: p })}
            />
          ))}
        </div>
      </fieldset>
      <footer>
        {message && <p role="status">{message}</p>}
        {pending ? (
          <>
            <p>
              {pending === "delete"
                ? `내 프리셋에서 ‘${personal?.name}’ 삭제를 확인해 주세요.`
                : `현재 디자인으로 ‘${key}’ 프리셋을 덮어쓸까요?`}
            </p>
            <button className="win98-btn-compact" disabled={busy} onClick={() => confirm(null)}>
              취소
            </button>
            <button
              className="win98-btn-compact win98-btn-primary"
              disabled={busy}
              onClick={() => void (pending === "delete" ? remove() : save())}
            >
              {pending === "delete" ? "삭제 확인" : "덮어쓰기"}
            </button>
          </>
        ) : (
          <>
            <p className="ui-muted">
              {personal
                ? "저장한 글꼴과 이미지도 불러옵니다. 크기는 현재 해상도에 맞춥니다."
                : "글꼴과 사용자 이미지는 유지하고, 크기는 현재 해상도에 맞춥니다."}
            </p>
            {personal && (
              <button
                className="win98-btn-compact"
                disabled={busy}
                onClick={() => {
                  setMessage("");
                  confirm("delete");
                }}
              >
                삭제
              </button>
            )}
            <button
              className="win98-btn-compact win98-btn-primary"
              disabled={!selection || busy}
              onClick={load}
            >
              편집기에 불러오기
            </button>
          </>
        )}
      </footer>
    </GuiDialog>
  );
}
