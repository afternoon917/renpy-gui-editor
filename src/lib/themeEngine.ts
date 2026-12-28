import spectrumLight from "@spectrum-web-components/styles/theme-light.css?inline";
import spectrumScale from "@spectrum-web-components/styles/scale-medium.css?inline";
import css98 from "98.css/dist/98.css?inline";
import css7 from "7.css/dist/7.css?inline";
import primerBorderCss from "@primer/primitives/dist/css/functional/size/border.css?inline";
import primerRadiusCss from "@primer/primitives/dist/css/functional/size/radius.css?inline";
import primerLightCss from "@primer/primitives/dist/css/functional/themes/light.css?inline";
import primerDarkCss from "@primer/primitives/dist/css/functional/themes/dark.css?inline";
import dsFontUrl from "@spiritov/ds.css/dist/assets/fonts/nitrods-font.ttf";
import { THEME_STORAGE_KEY, getThemeMeta, type UiThemeId } from "./themes";

const STYLE_TAG_ID = "renpy-vendor-theme-css";

function getVendorCss(id: UiThemeId): string {
  switch (id) {
    case "spectrum":
      return `${spectrumLight}\n${spectrumScale}`;
    case "win98":
      return css98;
    case "win7":
      // 7.css checks for attribute presence, which also matches aria-selected="false".
      return css7.replaceAll("[aria-selected]", '[aria-selected="true"]');
    case "primer-light":
      return `${primerBorderCss}\n${primerRadiusCss}\n${primerLightCss}`;
    case "primer-dark":
      return `${primerBorderCss}\n${primerRadiusCss}\n${primerDarkCss}`;
    case "ds":
      return `@font-face { font-family: "DS System"; src: url("${dsFontUrl}") format("truetype"); font-display: swap; }`;
    case "psone":
    case "paper":
      // Styled cleanly offline in src/styles/themes.css (avoids external Google Fonts / jsDelivr requests)
      return "";
  }
}

export function applyUiTheme(id: UiThemeId): void {
  const meta = getThemeMeta(id);
  const root = document.documentElement;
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

  document.title = `Ren'Py Studio — ${meta.shortName}`;
}
