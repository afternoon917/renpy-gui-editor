import { useRef } from "react";

interface BackdropEvent {
  target: unknown;
  currentTarget: unknown;
}

/**
 * Dismisses only when the press started and ended on the backdrop itself. A drag between the
 * window and the backdrop also dispatches click on the backdrop (their common ancestor).
 */
export function createBackdropDismiss() {
  let pressed = false;
  const onSelf = (e: BackdropEvent) => e.target === e.currentTarget;
  return {
    pointerDown: (e: BackdropEvent) => {
      pressed = onSelf(e);
    },
    pointerUp: (e: BackdropEvent) => {
      if (!onSelf(e)) pressed = false;
    },
    click: (e: BackdropEvent, onDismiss: () => void) => {
      const dismiss = pressed && onSelf(e);
      pressed = false;
      if (dismiss) onDismiss();
    },
  };
}

/** Event props for a modal backdrop element */
export function useBackdropDismiss(onDismiss: () => void) {
  const ref = useRef<ReturnType<typeof createBackdropDismiss> | null>(null);
  ref.current ??= createBackdropDismiss();
  const guard = ref.current;
  return {
    onPointerDown: guard.pointerDown,
    onPointerUp: guard.pointerUp,
    onClick: (e: BackdropEvent) => guard.click(e, onDismiss),
  };
}
