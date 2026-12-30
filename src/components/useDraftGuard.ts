import { useLayoutEffect, useRef, type RefObject } from "react";
import { useEditorStore } from "../store/editorStore";
import { isImeComposing, isTextInputElement } from "../lib/a11y";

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
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "pointerdown") return;
      if (event.type === "wheel") {
        if (!target.closest("#pane-timeline")) return;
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
            ? isTextInputElement(e.target)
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
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    const events = ["pointerdown","click","dragstart","contextmenu"];
    events.forEach(name => window.addEventListener(name, outside, true));
    window.addEventListener("wheel", outside, { capture: true, passive: false });
    window.addEventListener("keydown", key, true);
    window.addEventListener("beforeunload", unload);
    return () => {
      events.forEach(name => window.removeEventListener(name, outside, true));
      window.removeEventListener("wheel", outside, { capture: true });
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("beforeunload", unload);
    };
  }, [dirty, panel]);
  return { dialog, ask, finish, isPendingSave: () => pendingKind.current === "save" };
}
