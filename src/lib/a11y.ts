import { type RefObject, useEffect } from "react";

export function isImeComposing(e: { isComposing?: boolean; keyCode?: number; nativeEvent?: { isComposing?: boolean; keyCode?: number } }): boolean {
  if (e.isComposing || e.keyCode === 229) return true;
  if (e.nativeEvent?.isComposing || e.nativeEvent?.keyCode === 229) return true;
  return false;
}

export function isTextInputElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest(".cm-editor")) return true;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type.toLowerCase();
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes(type);
  }
  return false;
}

const FOCUS_MODALITY_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Enter",
  " ",
  "Escape",
  "F5",
  "F6",
  "F10",
]);

export function installFocusModalityTracker(): () => void {
  const root = document.documentElement;
  if (!root.dataset.focusModality) {
    root.dataset.focusModality = "pointer";
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || FOCUS_MODALITY_KEYS.has(e.key) || e.key.length === 1) {
      root.dataset.focusModality = "keyboard";
    }
  };

  const onPointerDown = () => {
    root.dataset.focusModality = "pointer";
  };

  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("pointerdown", onPointerDown, true);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("pointerdown", onPointerDown, true);
  };
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "button:not([disabled])",
    "[href]",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (el.closest("[aria-hidden='true']")) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  });
}

export interface FocusTrapOptions {
  initialFocusRef?: RefObject<HTMLElement | null>;
  restoreFocus?: boolean;
  onEscape?: () => void;
}

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: FocusTrapOptions = {},
): void {
  const { initialFocusRef, restoreFocus = true, onEscape } = options;

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;

    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      const target = initialFocusRef?.current ?? getFocusableElements(container)[0] ?? container;
      target?.focus();
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape" && onEscape) {
        e.preventDefault();
        e.stopPropagation();
        onEscape();
        return;
      }
      if (e.key !== "Tab") return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!current || current === first || !container.contains(current)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!current || current === last || !container.contains(current)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown, true);
      if (restoreFocus && prevFocused && prevFocused.isConnected) {
        window.setTimeout(() => {
          if (prevFocused.isConnected) prevFocused.focus();
        }, 0);
      }
    };
  }, [active, containerRef, initialFocusRef, restoreFocus, onEscape]);
}

export interface RovingOptions {
  orientation?: "horizontal" | "vertical" | "grid";
  cols?: number;
  wrap?: boolean;
  pageSize?: number;
}

export function computeRovingIndex(
  current: number,
  length: number,
  key: string,
  opts: RovingOptions = {},
): number | null {
  if (length <= 0) return null;
  const orientation = opts.orientation ?? "vertical";
  const wrap = opts.wrap ?? true;
  const cols = Math.max(1, opts.cols ?? 2);
  const pageSize = Math.max(1, opts.pageSize ?? 10);
  const safeCurrent = current >= 0 && current < length ? current : 0;

  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key === "PageUp") return Math.max(0, safeCurrent - pageSize);
  if (key === "PageDown") return Math.min(length - 1, safeCurrent + pageSize);

  const moveDelta = (delta: number): number => {
    const next = safeCurrent + delta;
    if (wrap) {
      return ((next % length) + length) % length;
    }
    return Math.max(0, Math.min(length - 1, next));
  };

  if (orientation === "horizontal") {
    if (key === "ArrowRight") return moveDelta(1);
    if (key === "ArrowLeft") return moveDelta(-1);
    return null;
  }

  if (orientation === "vertical") {
    if (key === "ArrowDown") return moveDelta(1);
    if (key === "ArrowUp") return moveDelta(-1);
    return null;
  }

  // Row-major grid navigation (WinUI convention)
  if (key === "ArrowRight") return moveDelta(1);
  if (key === "ArrowLeft") return moveDelta(-1);
  if (key === "ArrowDown") {
    const next = safeCurrent + cols;
    if (next < length) return next;
    return wrap ? safeCurrent % cols : safeCurrent;
  }
  if (key === "ArrowUp") {
    const next = safeCurrent - cols;
    if (next >= 0) return next;
    if (!wrap) return safeCurrent;
    const col = safeCurrent % cols;
    const lastRowStart = Math.floor((length - 1) / cols) * cols;
    return lastRowStart + col < length ? lastRowStart + col : Math.max(0, lastRowStart + col - cols);
  }
  return null;
}

export function cyclePaneRegion(direction: 1 | -1): boolean {
  const regions = Array.from(document.querySelectorAll<HTMLElement>("[data-pane-region]")).filter((el) => {
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0;
  });
  if (regions.length === 0) return false;

  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const currentIdx = active ? regions.findIndex((r) => r.contains(active)) : -1;
  const nextIdx =
    currentIdx === -1
      ? direction === 1
        ? 0
        : regions.length - 1
      : (currentIdx + direction + regions.length) % regions.length;

  const targetRegion = regions[nextIdx];
  const preferred = targetRegion.querySelector<HTMLElement>("[data-pane-focus]");
  if (preferred && preferred.getClientRects().length > 0) {
    preferred.focus();
    return true;
  }
  const cmContent = targetRegion.querySelector<HTMLElement>(".cm-content");
  if (cmContent) {
    cmContent.focus();
    return true;
  }
  const focusables = getFocusableElements(targetRegion);
  if (focusables.length > 0) {
    focusables[0].focus();
    return true;
  }
  targetRegion.focus();
  return true;
}
