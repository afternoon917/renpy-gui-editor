import { afterEach, expect, it, vi } from "vitest";
import { onFocusLeft } from "./a11y";

afterEach(() => vi.unstubAllGlobals());

it("reports focus leaving a menu only after the menu had it", () => {
  const win = new EventTarget();
  vi.stubGlobal("window", win);
  const focus = (where: string) => {
    const e = new Event("focusin");
    Object.defineProperty(e, "target", { value: where });
    win.dispatchEvent(e);
  };
  const left = vi.fn();
  const stop = onFocusLeft((t) => (t as unknown as string) === "menu", left);
  focus("row");
  expect(left).not.toHaveBeenCalled();
  focus("menu");
  focus("menu");
  expect(left).not.toHaveBeenCalled();
  focus("replace field");
  expect(left).toHaveBeenCalledTimes(1);
  stop();
  focus("row");
  expect(left).toHaveBeenCalledTimes(1);
});
