export type UiThemeId =
  | "primer-light"
  | "primer-dark"
  | "spectrum"
  | "spectrum-dark"
  | "win98"
  | "psone"
  | "paper";

export interface UiThemeMeta {
  id: UiThemeId;
  name: string;
  shortName: string;
  badge: string;
  isDark: boolean;
  isDefault?: boolean;
  description: string;
  library: string;
  license: string;
  sourceUrl: string;
  swatches: [string, string, string];
}

export const THEME_STORAGE_KEY = "renpy-studio-theme-v1";

export const UI_THEMES: UiThemeMeta[] = [
  {
    id: "primer-light",
    name: "Primer CSS (라이트)",
    shortName: "Primer Light",
    badge: "기본 테마",
    isDark: false,
    isDefault: true,
    description: "GitHub Primer 디자인 시스템 기반의 정갈하고 명료한 기본 라이트 IDE 테마입니다.",
    library: "Primer CSS (@primer/primitives)",
    license: "MIT",
    sourceUrl: "https://github.com/primer/css",
    swatches: ["#f6f8fa", "#ffffff", "#0969da"],
  },
  {
    id: "primer-dark",
    name: "Primer CSS (다크)",
    shortName: "Primer Dark",
    badge: "기본 다크",
    isDark: true,
    isDefault: true,
    description: "GitHub Primer Dark(#0d1117) 팔레트 기반의 눈이 편안한 기본 다크 IDE 테마입니다.",
    library: "Primer CSS (@primer/primitives)",
    license: "MIT",
    sourceUrl: "https://github.com/primer/css",
    swatches: ["#0d1117", "#151b23", "#4493f8"],
  },
  {
    id: "spectrum",
    name: "Spectrum (라이트)",
    shortName: "Spectrum Light",
    badge: "Adobe",
    isDark: false,
    description: "Adobe Spectrum의 밝은 회색 작업 영역과 파란색 강조선으로 선택과 포커스를 구분합니다.",
    library: "@spectrum-web-components/styles",
    license: "Apache-2.0",
    sourceUrl: "https://github.com/adobe/spectrum-web-components",
    swatches: ["#f8f8f8", "#e6e6e6", "#0265dc"],
  },
  {
    id: "spectrum-dark",
    name: "Spectrum (다크)",
    shortName: "Spectrum Dark",
    badge: "Adobe 다크",
    isDark: true,
    description: "Adobe Spectrum Dark(#1d1d1d/#323232) 기반의 차분한 다크 크리에이티브 스튜디오 테마입니다.",
    library: "@spectrum-web-components/styles",
    license: "Apache-2.0",
    sourceUrl: "https://github.com/adobe/spectrum-web-components",
    swatches: ["#1d1d1d", "#323232", "#54a3f6"],
  },
  {
    id: "paper",
    name: "Paper 노트",
    shortName: "PaperCSS",
    badge: "스케치",
    isDark: false,
    description: "손으로 그린 잉크 테두리와 따뜻한 크림 종이 질감의 노트북 테마입니다.",
    library: "papercss",
    license: "ISC",
    sourceUrl: "https://github.com/papercss/papercss",
    swatches: ["#f6f2e7", "#41403e", "#0b74d5"],
  },
  {
    id: "win98",
    name: "Windows 98",
    shortName: "98.css",
    badge: "클래식",
    isDark: false,
    description: "입체 베벨 회색 창과 네이비 타이틀바의 정통 Windows 98 UI입니다.",
    library: "98.css",
    license: "MIT",
    sourceUrl: "https://jdan.github.io/98.css/",
    swatches: ["#c0c0c0", "#000080", "#ffffe1"],
  },
  {
    id: "psone",
    name: "PlayStation 1",
    shortName: "PSone.css",
    badge: "레트로 RPG",
    isDark: true,
    description: "코발트-네이비 그라디언트와 골드 포인트의 PS1 / FF7 BIOS 감성입니다.",
    library: "PSone.css",
    license: "MIT",
    sourceUrl: "https://github.com/micah5/PSone.css",
    swatches: ["#0D2289", "#06093B", "#C6C843"],
  },
];

export function isValidThemeId(raw: string | null | undefined): raw is UiThemeId {
  return UI_THEMES.some((t) => t.id === raw);
}

export function getDefaultThemeId(): UiThemeId {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "primer-dark"
      : "primer-light";
  }
  return "primer-light";
}

export function loadSavedThemeId(): UiThemeId {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "blades-light") return "primer-light";
    if (raw === "blades-dark") return "primer-dark";
    if (isValidThemeId(raw)) return raw;
  } catch {
    // ignore storage access failures
  }
  return getDefaultThemeId();
}

export function getThemeMeta(id: UiThemeId): UiThemeMeta {
  return UI_THEMES.find((t) => t.id === id) ?? UI_THEMES[0];
}
