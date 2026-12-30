import { useEffect, useId, useRef } from "react";
import {
  registerConfirmDialogHost,
  useConfirmDialogStore,
  type ConfirmResult,
} from "../lib/confirmDialog";

export function ConfirmDialog() {
  const request = useConfirmDialogStore((s) => s.request);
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
      {request && (
        <div className="min-w-[min(360px,80vw)] max-w-[min(460px,90vw)]">
          <h2 id={titleId} className="text-[13px] font-bold text-[var(--ui-text)]">
            {request.title}
          </h2>
          <p
            id={descId}
            className="my-3 text-[12px] leading-relaxed text-[var(--ui-text)] whitespace-pre-line"
          >
            {request.message}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {request.mode === "unsaved" && (
              <>
                <button
                  ref={cancelBtnRef}
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => settle("cancel")}
                >
                  {request.cancelLabel ?? "취소"}
                </button>
                <button
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => settle("discard")}
                >
                  {request.discardLabel ?? "버리기"}
                </button>
                <button
                  ref={primaryBtnRef}
                  type="button"
                  className={`win98-btn-compact ${request.danger ? "" : "win98-btn-primary"}`}
                  style={
                    request.danger
                      ? {
                          color: "var(--ui-danger)",
                          borderColor: "var(--ui-danger)",
                          fontWeight: 700,
                        }
                      : undefined
                  }
                  onClick={() => settle("save")}
                >
                  {request.saveLabel ?? "저장 후 계속"}
                </button>
              </>
            )}
            {request.mode === "confirm" && (
              <>
                <button
                  ref={cancelBtnRef}
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => settle(false)}
                >
                  {request.cancelLabel ?? "취소"}
                </button>
                <button
                  ref={primaryBtnRef}
                  type="button"
                  className={`win98-btn-compact ${request.danger ? "" : "win98-btn-primary"}`}
                  style={
                    request.danger
                      ? {
                          color: "var(--ui-danger)",
                          borderColor: "var(--ui-danger)",
                          fontWeight: 700,
                        }
                      : undefined
                  }
                  onClick={() => settle(true)}
                >
                  {request.confirmLabel ?? "확인"}
                </button>
              </>
            )}
            {request.mode === "alert" && (
              <button
                ref={primaryBtnRef}
                type="button"
                className="win98-btn-compact win98-btn-primary"
                onClick={() => settle(undefined)}
              >
                {request.confirmLabel ?? "확인"}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
