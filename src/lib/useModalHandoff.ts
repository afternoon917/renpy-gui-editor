import { useEffect, useRef } from "react";

let activeModals = 0;
let lastCloseTs = -Infinity;

/**
 * Tracks modal-to-modal handoffs so backdrop opacity does not flash
 * when one modal closes and another opens immediately.
 */
export function useModalHandoff(open: boolean): boolean {
  const prevOpenRef = useRef(false);
  const handoffRef = useRef(false);

  if (open && !prevOpenRef.current) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    handoffRef.current = activeModals > 0 || now - lastCloseTs < 64;
  } else if (!open && prevOpenRef.current) {
    handoffRef.current = false;
  }
  prevOpenRef.current = open;

  useEffect(() => {
    if (!open) return;
    activeModals += 1;
    return () => {
      activeModals = Math.max(0, activeModals - 1);
      lastCloseTs = typeof performance !== "undefined" ? performance.now() : Date.now();
    };
  }, [open]);

  return open ? handoffRef.current : false;
}
