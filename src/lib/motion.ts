import { loadSavedThemeId, type UiThemeId } from "./themes";

export type MotionPref = "on" | "reduced" | "off";
export type MotionLevel = "on" | "reduced" | "off";
export type MotionKind = "quick" | "fast" | "enter" | "exit" | "move" | "camera" | "mark";
export type ArrivalTone = "default" | "subtle" | "outline";

export const MOTION_STORAGE_KEY = "renpy-studio-motion-v1";

export interface MotionTokenSet {
  quick: number;
  fast: number;
  enter: number;
  exit: number;
  move: number;
  camera: number;
  mark: number;
  shift: number;
}

export const MOTION_TOKENS: Record<"default" | "reduced" | "psone" | "off", MotionTokenSet> = {
  default: { quick: 80, fast: 120, enter: 140, exit: 90, move: 180, camera: 180, mark: 600, shift: 4 },
  reduced: { quick: 80, fast: 100, enter: 100, exit: 90, move: 0, camera: 0, mark: 700, shift: 0 },
  psone: { quick: 80, fast: 80, enter: 80, exit: 0, move: 120, camera: 0, mark: 600, shift: 4 },
  off: { quick: 0, fast: 0, enter: 0, exit: 0, move: 0, camera: 0, mark: 700, shift: 0 },
};

const activeAnimations = new WeakMap<Element, Animation>();
const arrivalTimers = new WeakMap<HTMLElement, number>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeMotionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadMotionPref(): MotionPref {
  if (typeof localStorage === "undefined") return "on";
  try {
    const raw = localStorage.getItem(MOTION_STORAGE_KEY);
    if (raw === "on" || raw === "reduced" || raw === "off") return raw;
  } catch {
    // ignore storage errors
  }
  return "on";
}

export function resolveSystemReducedMotion(): boolean {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  }
  return false;
}

export function resolveMotionLevel(
  pref: MotionPref,
  osReduced: boolean,
  themeId: UiThemeId,
): MotionLevel {
  if (pref === "off" || themeId === "win98") return "off";
  if (osReduced || pref === "reduced") return "reduced";
  return "on";
}

export function applyMotionLevel(themeId?: UiThemeId): MotionLevel {
  const pref = loadMotionPref();
  const osReduced = resolveSystemReducedMotion();
  const docTheme =
    typeof document !== "undefined"
      ? (document.documentElement.dataset.uiTheme as UiThemeId | undefined)
      : undefined;
  const resolvedTheme: UiThemeId = themeId ?? docTheme ?? loadSavedThemeId();
  const level = resolveMotionLevel(pref, osReduced, resolvedTheme);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.motion = level;
  }
  notifyListeners();
  return level;
}

export function saveMotionPref(pref: MotionPref): void {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(MOTION_STORAGE_KEY, pref);
    } catch {
      // ignore storage errors
    }
  }
  applyMotionLevel();
}

function getActiveTokenSet(): MotionTokenSet {
  if (typeof document === "undefined") return MOTION_TOKENS.default;
  const level = document.documentElement.dataset.motion as MotionLevel | undefined;
  const theme = document.documentElement.dataset.uiTheme as UiThemeId | undefined;
  if (level === "off" || theme === "win98") return MOTION_TOKENS.off;
  if (level === "reduced") return MOTION_TOKENS.reduced;
  if (theme === "psone") return MOTION_TOKENS.psone;
  return MOTION_TOKENS.default;
}

function resolveEasing(kind: Exclude<MotionKind, "mark" | "camera">): string {
  const theme =
    typeof document !== "undefined"
      ? (document.documentElement.dataset.uiTheme as UiThemeId | undefined)
      : undefined;
  if (theme === "psone") {
    if (kind === "move") return "steps(4, end)";
    if (kind === "exit") return "cubic-bezier(.4, 0, 1, 1)";
    return "steps(3, end)";
  }
  if (kind === "move") return "cubic-bezier(.3, 0, .1, 1)";
  if (kind === "exit") return "cubic-bezier(.4, 0, 1, 1)";
  return "cubic-bezier(.2, 0, 0, 1)";
}

/** JS motion entry point 1: resolve duration in ms respecting motion level and theme. */
export function motionMs(kind: MotionKind): number {
  return getActiveTokenSet()[kind];
}

/** JS motion entry point 2: play a cancellable Web Animation without fill: forwards. */
export function playMotion(
  el: Element | null | undefined,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  kind: Exclude<MotionKind, "mark" | "camera">,
): Animation | null {
  if (!el) return null;
  const prev = activeAnimations.get(el);
  if (prev) {
    activeAnimations.delete(el);
    try {
      prev.cancel();
    } catch {
      // ignore already-finished animations
    }
  }
  const duration = motionMs(kind);
  if (duration <= 0 || typeof el.animate !== "function") return null;

  const anim = el.animate(keyframes, {
    duration,
    easing: resolveEasing(kind),
  });
  activeAnimations.set(el, anim);
  const cleanup = () => {
    if (activeAnimations.get(el) === anim) {
      activeAnimations.delete(el);
    }
  };
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
  return anim;
}

/** JS motion entry point 3: play arrival highlight cue (600ms animated / 700ms static in reduced or off). */
export function playArrival(
  el: HTMLElement | null | undefined,
  tone: ArrivalTone = "default",
): void {
  if (!el) return;
  const prevTimer = arrivalTimers.get(el);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
    arrivalTimers.delete(el);
  }
  if (el.dataset.arrive) {
    delete el.dataset.arrive;
    void el.offsetWidth;
  }
  el.dataset.arrive = tone;
  const duration = motionMs("mark");
  const timerId = window.setTimeout(() => {
    arrivalTimers.delete(el);
    if (el.dataset.arrive === tone) {
      delete el.dataset.arrive;
    }
  }, duration);
  arrivalTimers.set(el, timerId);
}
