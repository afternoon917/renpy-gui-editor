import { describe, expect, it, beforeEach } from "vitest";
import motionCssRaw from "../styles/motion.css?raw";
import {
  MOTION_STORAGE_KEY,
  MOTION_TOKENS,
  loadMotionPref,
  resolveMotionLevel,
  type MotionPref,
} from "./motion";
import { UI_THEMES } from "./themes";

const allCssFiles = import.meta.glob<string>("../**/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

const allTsxFiles = import.meta.glob<string>("../**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

function extractCssBlock(css: string, selectorHeader: string): string {
  const idx = css.indexOf(selectorHeader);
  if (idx < 0) return "";
  const open = css.indexOf("{", idx);
  if (open < 0) return "";
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return "";
}

function parseTokenValues(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /(--motion-[a-z-]+)\s*:\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    out[m[1]] = m[2].trim();
  }
  return out;
}

describe("motion foundation", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      },
    });
  });

  it("resolves all 3 prefs × 2 OS settings × 7 themes (42 combinations)", () => {
    const prefs: MotionPref[] = ["on", "reduced", "off"];
    let count = 0;
    for (const pref of prefs) {
      for (const osReduced of [false, true]) {
        for (const theme of UI_THEMES) {
          count += 1;
          const got = resolveMotionLevel(pref, osReduced, theme.id);
          let expected: "on" | "reduced" | "off";
          if (pref === "off" || theme.id === "win98") expected = "off";
          else if (osReduced || pref === "reduced") expected = "reduced";
          else expected = "on";
          expect(got, `pref=${pref} osReduced=${osReduced} theme=${theme.id}`).toBe(expected);
        }
      }
    }
    expect(count).toBe(42);
  });

  it("falls back to 'on' for missing or corrupt localStorage values", () => {
    expect(loadMotionPref()).toBe("on");
    for (const bad of ["", "invalid", "123", "true", "ON", '{"pref":"off"}']) {
      localStorage.setItem(MOTION_STORAGE_KEY, bad);
      expect(loadMotionPref()).toBe("on");
    }
    localStorage.setItem(MOTION_STORAGE_KEY, "reduced");
    expect(loadMotionPref()).toBe("reduced");
    localStorage.setItem(MOTION_STORAGE_KEY, "off");
    expect(loadMotionPref()).toBe("off");
  });

  it("loads raw motion.css and keeps CSS tokens in sync with MOTION_TOKENS", () => {
    expect(motionCssRaw.length).toBeGreaterThan(0);

    const blocks: Array<{ key: keyof typeof MOTION_TOKENS; selector: string }> = [
      { key: "default", selector: ":root {" },
      { key: "psone", selector: ':root[data-ui-theme="psone"] {' },
      { key: "reduced", selector: ':root:root[data-motion="reduced"] {' },
      { key: "off", selector: ':root:root[data-motion="off"] {' },
    ];

    for (const { key, selector } of blocks) {
      const tokens = parseTokenValues(extractCssBlock(motionCssRaw, selector));
      const ts = MOTION_TOKENS[key];
      expect(tokens["--motion-quick"], `${key}.quick`).toBe(`${ts.quick}ms`);
      expect(tokens["--motion-fast"], `${key}.fast`).toBe(`${ts.fast}ms`);
      expect(tokens["--motion-enter"], `${key}.enter`).toBe(`${ts.enter}ms`);
      expect(tokens["--motion-exit"], `${key}.exit`).toBe(`${ts.exit}ms`);
      expect(tokens["--motion-move"], `${key}.move`).toBe(`${ts.move}ms`);
      expect(tokens["--motion-mark"], `${key}.mark`).toBe(`${ts.mark}ms`);
      expect(tokens["--motion-shift"], `${key}.shift`).toBe(`${ts.shift}px`);
    }
  });

  it("contains zero transition-all, zero * animation:none, and zero hardcoded numeric ms transitions", () => {
    const cssEntries = Object.entries(allCssFiles);
    const tsxEntries = Object.entries(allTsxFiles);
    expect(cssEntries.length).toBeGreaterThan(0);
    expect(tsxEntries.length).toBeGreaterThan(0);

    const transitionAllHits: string[] = [];
    const hardcodedMsHits: string[] = [];
    const starAnimNoneHits: string[] = [];

    for (const [rel, content] of tsxEntries) {
      if (/\btransition-all\b/.test(content)) {
        transitionAllHits.push(rel);
      }
      if (/\bduration-(?:75|100|150|200|300|500|700|1000)\b/.test(content)) {
        hardcodedMsHits.push(rel);
      }
    }

    for (const [rel, content] of cssEntries) {
      expect(content.length, `raw CSS ${rel}`).toBeGreaterThan(0);
      if (/transition\s*:\s*all\b/.test(content)) {
        transitionAllHits.push(rel);
      }
      if (/\*\s*\{[^}]*animation\s*:\s*none/.test(content)) {
        starAnimNoneHits.push(rel);
      }
      const lines = content.split(/\r?\n/);
      lines.forEach((line: string, idx: number) => {
        if (/transition(?:-duration)?\s*:/.test(line)) {
          const msMatches = line.match(/\b[1-9]\d*ms\b|\b0?\.\d+s\b/g);
          if (msMatches) {
            hardcodedMsHits.push(`${rel}:${idx + 1} (${msMatches.join(", ")})`);
          }
        }
      });
    }

    expect(transitionAllHits).toEqual([]);
    expect(starAnimNoneHits).toEqual([]);
    expect(hardcodedMsHits).toEqual([]);
  });
});
