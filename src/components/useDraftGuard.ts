import { useLayoutEffect, useRef, type RefObject } from "react";
import { useEditorStore } from "../store/editorStore";
import { isImeComposing, isTextUndoTarget } from "../lib/a11y";
import { isCloseApproved, isReloadKey, uiScaleKeyAction } from "../lib/browserKeys";

/** Hold navigation while the inspector owns an uncommitted edit. */
export function useDraftGuard(
  panel: RefObject<HTMLDivElement | null>,
  dirty: boolean,
  onAsk?: () => void,
) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<(() => void) | null>(null);
  const pendingKind = useRef<"save" | "other" | null>(null);
  const onAskRef = useRef(onAsk);
  onAskRef.current = onAsk;

  function ask(resume: () => void, kind: "save" | "other" = "other") {
    if (!dialog.current || dialog.current.open) return;
    onAskRef.current?.();
    pending.current = resume;
    pendingKind.current = kind;
    dialog.current.showModal();
  }

  function finish(resume: boolean) {
    const action = pending.current;
    pending.current = null;
    pendingKind.current = null;
    dialog.current?.close();
    if (resume && action) requestAnimationFrame(action);
  }

  useLayoutEffect(() => {
    if (!dirty) return;
    useEditorStore.getState().setAutoPlaying(false);
    const outside = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || panel.current?.contains(target) || target.closest('[role="menu"]') || target.closest("dialog[open]")) return;
      // Scrolling and Ctrl+wheel scale are harmless; only the timeline scrubber's wheel moves the cursor.
      if (event instanceof WheelEvent && (event.ctrlKey || event.metaKey || !target.closest('#pane-timeline [role="slider"]'))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "pointerdown") return;
      if (event.type === "wheel") {
        ask(() => {});
        return;
      }
      const button = target.closest<HTMLElement>("button,[role=option],[role=treeitem],[role=tab]");
      const row = target.closest<HTMLElement>("[data-block-idx]");
      const index = row?.dataset.blockIdx;
      const pointer = event instanceof MouseEvent ? { clientX: event.clientX, clientY: event.clientY } : null;
      ask(() => {
        if (event.type === "contextmenu" && pointer) {
          target.dispatchEvent(new MouseEvent("contextmenu", { ...pointer, bubbles: true, cancelable: true }));
        } else if (button?.isConnected) button.click();
        else if (index != null) useEditorStore.getState().selectBlock(Number(index));
        else if (pointer && target.closest(".cm-content,[role=slider]")) {
          target.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, bubbles: true }));
          target.dispatchEvent(new MouseEvent("mousedown", { ...pointer, bubbles: true }));
          target.dispatchEvent(new PointerEvent("pointerup", { ...pointer, bubbles: true }));
          target.dispatchEvent(new MouseEvent("mouseup", { ...pointer, bubbles: true }));
        }
        else if (target instanceof HTMLElement) target.focus();
      });
    };
    const key = (e: KeyboardEvent) => {
      if (dialog.current?.open) {
        e.stopImmediatePropagation();
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      if (isImeComposing(e)) return;
      if (uiScaleKeyAction(e) || (isReloadKey(e) && e.key !== "F5")) return;
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();
      const isUndoRedo = mod && (lower === "z" || lower === "y");
      const inPanel = Boolean(panel.current?.contains(e.target as Node));
      if (
        inPanel &&
        !["F5", "F6"].includes(e.key) &&
        (!mod ||
          (isUndoRedo
            ? isTextUndoTarget(e.target)
            : ["a", "c", "v", "x", "enter", "arrowleft", "arrowright", "arrowup", "arrowdown", "home", "end", "backspace", "delete"].includes(lower)))
      ) {
        return;
      }
      if (["Control","Meta","Shift","Alt"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const isSave = mod && !e.shiftKey && lower === "s";
      ask(() => {
        if (isSave) void useEditorStore.getState().saveActiveFile();
        else window.dispatchEvent(new KeyboardEvent("keydown", e));
      }, isSave ? "save" : "other");
    };
    // Tabbing out into the code editor would let typing (IME composition cannot be cancelled)
    // shift the edited block and discard the draft, so settle the draft first.
    const focusIn = (e: FocusEvent) => {
      const { target, relatedTarget: from } = e;
      if (!(target instanceof HTMLElement) || !target.closest(".cm-content") || panel.current?.contains(target)) return;
      if (!(from instanceof HTMLElement) || !panel.current?.contains(from)) return;
      if (!dialog.current || document.querySelector("dialog[open]")) return;
      from.focus();
      ask(() => target.focus());
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (isCloseApproved()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    const events = ["pointerdown","click","dragstart","contextmenu"];
    events.forEach(name => window.addEventListener(name, outside, true));
    window.addEventListener("wheel", outside, { capture: true, passive: false });
    window.addEventListener("keydown", key, true);
    window.addEventListener("focusin", focusIn);
    window.addEventListener("beforeunload", unload);
    return () => {
      events.forEach(name => window.removeEventListener(name, outside, true));
      window.removeEventListener("wheel", outside, { capture: true });
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("focusin", focusIn);
      window.removeEventListener("beforeunload", unload);
    };
  }, [dirty, panel]);
  return { dialog, ask, finish, isPendingSave: () => pendingKind.current === "save" };
}
