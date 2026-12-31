import { describe, expect, it, vi } from "vitest";
import { createBackdropDismiss } from "./backdropDismiss";

const backdrop = { id: "backdrop" };
const input = { id: "input" };
const on = (target: object) => ({ target, currentTarget: backdrop });

function press(down: object, up: object, click: object) {
  const guard = createBackdropDismiss();
  const dismiss = vi.fn();
  guard.pointerDown(on(down));
  guard.pointerUp(on(up));
  guard.click(on(click), dismiss);
  return dismiss.mock.calls.length;
}

describe("backdrop dismiss", () => {
  it("closes on a real backdrop click", () => {
    expect(press(backdrop, backdrop, backdrop)).toBe(1);
  });

  it("ignores drags that cross the window edge in either direction", () => {
    expect(press(input, backdrop, backdrop)).toBe(0);
    expect(press(backdrop, input, backdrop)).toBe(0);
  });

  it("ignores clicks inside the window and does not reuse an old press", () => {
    expect(press(input, input, input)).toBe(0);
    const guard = createBackdropDismiss();
    const dismiss = vi.fn();
    guard.pointerDown(on(backdrop));
    guard.click(on(backdrop), dismiss);
    guard.click(on(backdrop), dismiss);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});
