export type UiThemeId =
  | "primer-light"
  | "primer-dark"
  | "spectrum"
  | "win7"
  | "win98"
  | "psone"
  | "paper"
  | "ds";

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
    name: "Spectrum",
    shortName: "Spectrum",
    badge: "Adobe",
    isDark: false,
    description: "Adobe Spectrum의 밝은 회색 작업 영역과 파란색 강조선으로 선택과 포커스를 구분합니다.",
    library: "@spectrum-web-components/styles",
    license: "Apache-2.0",
    sourceUrl: "https://github.com/adobe/spectrum-web-components",
    swatches: ["#f8f8f8", "#e6e6e6", "#0265dc"],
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
    id: "win7",
    name: "Windows 7 Aero",
    shortName: "7.css",
    badge: "Aero Glass",
    isDark: false,
    description: "유광 블루 에어로 글래스와 그라디언트 버튼의 Windows 7 UI입니다.",
    library: "7.css",
    license: "MIT",
    sourceUrl: "https://github.com/khang-nd/7.css",
    swatches: ["#eef3fa", "#4580c4", "#bee6fd"],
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
  {
    id: "ds",
    name: "Nintendo DS Lite",
    shortName: "ds.css",
    badge: "픽셀 격자",
    isDark: false,
    description: "모눈 격자 터치스크린, 다크 상단 바, 각진 픽셀 모서리의 DS UI입니다.",
    library: "@spiritov/ds.css",
    license: "ISC",
    sourceUrl: "https://github.com/spiritov/ds.css",
    swatches: ["#e3e3e3", "#282828", "#e36100"],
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
