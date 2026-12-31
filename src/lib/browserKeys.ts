/** WebView/browser accelerators that would reload, save or print the app page itself. */

export interface BrowserKeyEvent {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** Letter of a Ctrl/Cmd chord. Falls back to `code` when an IME or Hangul layout hides the letter. */
function chordLetter(e: BrowserKeyEvent): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  return /^Key[A-Z]$/.test(e.code ?? "") ? e.code!.slice(3).toLowerCase() : "";
}

/** F5 / Ctrl+R / Ctrl+Shift+R reload the WebView and drop unsaved work. */
export function isReloadKey(e: BrowserKeyEvent): boolean {
  if (e.key === "F5" || e.code === "F5") return true;
  return (e.ctrlKey || e.metaKey) && !e.altKey && chordLetter(e) === "r";
}

/**
 * Whether the browser default must be cancelled before any other handler runs.
 * `noAppAction` = a modal is open or an IME is composing, so the app router will not
 * claim Ctrl+S / Ctrl+P and the browser's save/print dialog would open instead.
 */
export function shouldBlockBrowserKey(e: BrowserKeyEvent, noAppAction: boolean): boolean {
  if (isReloadKey(e)) return true;
  if (!noAppAction || !(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const letter = chordLetter(e);
  return letter === "s" || letter === "p";
}

/** Ctrl/Cmd + (= + - _ 0): UI scale accelerators, available even inside modals. */
export function uiScaleKeyAction(e: BrowserKeyEvent): "up" | "down" | "reset" | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === "=" || e.key === "+") return "up";
  if (e.key === "-" || e.key === "_") return "down";
  return e.key === "0" ? "reset" : null;
}

let closeApproved = false;

/** Set once the user confirmed closing the window, so beforeunload guards do not ask again. */
export function setCloseApproved(approved: boolean): void {
  closeApproved = approved;
}

export function isCloseApproved(): boolean {
  return closeApproved;
}
