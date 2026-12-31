import { describe, expect, it } from "vitest";
import { type BrowserKeyEvent, isReloadKey, shouldBlockBrowserKey, uiScaleKeyAction } from "./browserKeys";

const key = (k: string, extra: Partial<BrowserKeyEvent> = {}): BrowserKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
});

describe("browser accelerator guard", () => {
  it("blocks every reload chord whether or not a modal is open", () => {
    for (const modal of [false, true]) {
      expect(shouldBlockBrowserKey(key("F5"), modal)).toBe(true);
      expect(shouldBlockBrowserKey(key("r", { ctrlKey: true }), modal)).toBe(true);
      expect(shouldBlockBrowserKey(key("R", { ctrlKey: true }), modal)).toBe(true); // Ctrl+Shift+R
      expect(shouldBlockBrowserKey(key("r", { metaKey: true }), modal)).toBe(true);
    }
  });

  it("recognises the chord while a Hangul IME hides the letter", () => {
    expect(isReloadKey(key("Process", { code: "KeyR", ctrlKey: true }))).toBe(true);
    expect(isReloadKey(key("ㄱ", { code: "KeyR", ctrlKey: true }))).toBe(true);
    // A Latin layout reports its own letter, which wins over the key position
    expect(isReloadKey(key("p", { code: "KeyR", ctrlKey: true }))).toBe(false);
  });

  it("blocks save and print only when the app will not act on them", () => {
    for (const k of ["s", "p"]) {
      expect(shouldBlockBrowserKey(key(k, { ctrlKey: true }), true)).toBe(true);
      expect(shouldBlockBrowserKey(key(k, { ctrlKey: true }), false)).toBe(false);
      expect(shouldBlockBrowserKey(key(k), true)).toBe(false);
    }
  });

  it("leaves typing, F12 and Alt chords alone", () => {
    for (const e of [key("r"), key("F12"), key("r", { ctrlKey: true, altKey: true }), key("p", { ctrlKey: true, altKey: true })]) {
      expect(shouldBlockBrowserKey(e, true)).toBe(false);
    }
  });

  it("maps UI scale chords", () => {
    expect(uiScaleKeyAction(key("+", { ctrlKey: true }))).toBe("up");
    expect(uiScaleKeyAction(key("-", { ctrlKey: true }))).toBe("down");
    expect(uiScaleKeyAction(key("0", { ctrlKey: true }))).toBe("reset");
    expect(uiScaleKeyAction(key("+"))).toBeNull();
  });
});
