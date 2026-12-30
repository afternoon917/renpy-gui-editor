import { useEffect, useId, useRef } from "react";
import {
  registerConfirmDialogHost,
  useConfirmDialogStore,
  type ConfirmResult,
} from "../lib/confirmDialog";

export function ConfirmDialog() {
  const request = useConfirmDialogStore((s) => s.request);
  const lastRequestRef = useRef(request);
  if (request) {
    lastRequestRef.current = request;
  }
  const shown = request ?? lastRequestRef.current;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const restoreElRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => registerConfirmDialogHost(), []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (request) {
      if (!dlg.open) {
        restoreElRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dlg.showModal();
      }
      const focusTarget = request.danger ? cancelBtnRef.current : primaryBtnRef.current;
      window.requestAnimationFrame(() => {
        if (dlg.open) focusTarget?.focus();
      });
    } else if (dlg.open) {
      dlg.close();
      const prev = restoreElRef.current;
      restoreElRef.current = null;
      if (prev && prev.isConnected) {
        window.requestAnimationFrame(() => prev.focus());
      }
    }
  }, [request]);

  const settle = (result: ConfirmResult) => {
    const current = useConfirmDialogStore.getState().request;
    if (!current) return;
    useConfirmDialogStore.getState().setRequest(null);
    current.resolve(result);
  };

  return (
    <dialog
      ref={dialogRef}
      className="draft-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(e) => {
        e.preventDefault();
        if (!request) return;
        if (request.mode === "unsaved") settle("cancel");
        else if (request.mode === "confirm") settle(false);
        else settle(undefined);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
        }
      }}
    >
      {shown && (
        <div className="min-w-[min(360px,80vw)] max-w-[min(460px,90vw)]">
          <h2 id={titleId} className="text-[13px] font-bold text-[var(--ui-text)]">
            {shown.title}
          </h2>
          <p
            id={descId}
            className="my-3 text-[12px] leading-relaxed text-[var(--ui-text)] whitespace-pre-line"
          >
            {shown.message}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {shown.mode === "unsaved" && (
              <>
                <button
                  ref={cancelBtnRef}
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => settle("cancel")}
                >
                  {shown.cancelLabel ?? "취소"}
                </button>
                <button
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => settle("discard")}
                >
                  {shown.discardLabel ?? "버리기"}
                </button>
                <button
                  ref={primaryBtnRef}
                  type="button"
                  className={`win98-btn-compact ${shown.danger ? "" : "win98-btn-primary"}`}
                  style={
                    shown.danger
                      ? {
                          color: "var(--ui-danger)",
                          borderColor: "var(--ui-danger)",
                          fontWeight: 700,
                        }
                      : undefined
                  }
                  onClick={() => settle("save")}
                >
                  {shown.saveLabel ?? "저장 후 계속"}
                </button>
              </>
            )}
            {shown.mode === "confirm" && (
              <>
                <button
                  ref={cancelBtnRef}
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => settle(false)}
                >
                  {shown.cancelLabel ?? "취소"}
                </button>
                <button
                  ref={primaryBtnRef}
                  type="button"
                  className={`win98-btn-compact ${shown.danger ? "" : "win98-btn-primary"}`}
                  style={
                    shown.danger
                      ? {
                          color: "var(--ui-danger)",
                          borderColor: "var(--ui-danger)",
                          fontWeight: 700,
                        }
                      : undefined
                  }
                  onClick={() => settle(true)}
                >
                  {shown.confirmLabel ?? "확인"}
                </button>
              </>
            )}
            {shown.mode === "alert" && (
              <button
                ref={primaryBtnRef}
                type="button"
                className="win98-btn-compact win98-btn-primary"
                onClick={() => settle(undefined)}
              >
                {shown.confirmLabel ?? "확인"}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
