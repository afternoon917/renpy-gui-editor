import spectrumLight from "@spectrum-web-components/styles/theme-light.css?inline";
import spectrumDark from "@spectrum-web-components/styles/theme-dark.css?inline";
import spectrumScale from "@spectrum-web-components/styles/scale-medium.css?inline";
import css98 from "98.css/dist/98.css?inline";
import primerBorderCss from "@primer/primitives/dist/css/functional/size/border.css?inline";
import primerRadiusCss from "@primer/primitives/dist/css/functional/size/radius.css?inline";
import primerLightCss from "@primer/primitives/dist/css/functional/themes/light.css?inline";
import primerDarkCss from "@primer/primitives/dist/css/functional/themes/dark.css?inline";
import { applyMotionLevel } from "./motion";
import { THEME_STORAGE_KEY, getThemeMeta, type UiThemeId } from "./themes";

const STYLE_TAG_ID = "renpy-vendor-theme-css";
let switchRafA: number | null = null;
let switchRafB: number | null = null;

function getVendorCss(id: UiThemeId): string {
  switch (id) {
    case "spectrum":
      return `${spectrumLight}\n${spectrumScale}`;
    case "spectrum-dark":
      return `${spectrumDark}\n${spectrumScale}`;
    case "win98":
      return css98;
    case "primer-light":
      return `${primerBorderCss}\n${primerRadiusCss}\n${primerLightCss}`;
    case "primer-dark":
      return `${primerBorderCss}\n${primerRadiusCss}\n${primerDarkCss}`;
    case "psone":
    case "paper":
      // Styled cleanly offline in src/styles/themes.css (avoids external Google Fonts / jsDelivr requests)
      return "";
  }
}

export function applyUiTheme(id: UiThemeId): void {
  const meta = getThemeMeta(id);
  const root = document.documentElement;
  if (typeof window !== "undefined") {
    if (switchRafA !== null) window.cancelAnimationFrame(switchRafA);
    if (switchRafB !== null) window.cancelAnimationFrame(switchRafB);
    switchRafA = null;
    switchRafB = null;
  }
  root.dataset.themeSwitching = "1";
  root.dataset.uiTheme = meta.id;
  root.dataset.theme = meta.isDark ? "dark" : "light";
  root.style.colorScheme = meta.isDark ? "dark" : "light";

  if (meta.id === "primer-light") {
    root.dataset.colorMode = "light";
    root.dataset.lightTheme = "light";
    delete root.dataset.darkTheme;
  } else if (meta.id === "primer-dark") {
    root.dataset.colorMode = "dark";
    root.dataset.darkTheme = "dark";
    delete root.dataset.lightTheme;
  } else {
    delete root.dataset.colorMode;
    delete root.dataset.lightTheme;
    delete root.dataset.darkTheme;
  }

  let styleEl = document.getElementById(STYLE_TAG_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_TAG_ID;
  }
  // Always keep vendor stylesheet before Tailwind/app stylesheets so semantic overrides win cleanly.
  if (document.head.firstChild !== styleEl) {
    document.head.prepend(styleEl);
  }
  styleEl.textContent = getVendorCss(meta.id);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, meta.id);
  } catch {
    // ignore storage errors
  }

  applyMotionLevel(meta.id);
  document.title = `Ren'Py Studio — ${meta.shortName}`;

  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    switchRafA = window.requestAnimationFrame(() => {
      switchRafA = null;
      switchRafB = window.requestAnimationFrame(() => {
        switchRafB = null;
        delete root.dataset.themeSwitching;
      });
    });
  } else {
    delete root.dataset.themeSwitching;
  }
}
