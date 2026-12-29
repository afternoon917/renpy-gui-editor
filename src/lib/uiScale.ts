import { isTauri } from "./api";

export const UI_SCALE_MIN = 0.75;
export const UI_SCALE_MAX = 1.5;
export const UI_SCALE_DEFAULT = 1.0;
export const UI_SCALE_WHEEL_STEP = 0.05;
export const UI_SCALE_KEY_STEP = 0.1;
export const UI_SCALE_PRESETS = [0.8, 0.9, 1.0, 1.1, 1.25, 1.4, 1.5] as const;

export function clampUiScale(val: number): number {
  if (!Number.isFinite(val)) return UI_SCALE_DEFAULT;
  const rounded = Math.round(val * 100) / 100;
  return Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, rounded));
}

export function formatScalePct(scale: number): string {
  return `${Math.round(clampUiScale(scale) * 100)}%`;
}

/**
 * Returns the active CSS zoom factor for coordinate compensation in CSS zoom fallback mode
 * (browser preview or Android Tauri where native WebView setZoom is unavailable).
 * In desktop Tauri native WebView2 zoom mode, style.zoom is cleared so this returns 1.
 */
export function getCssZoomFactor(): number {
  if (typeof document === "undefined") return 1;
  const raw = parseFloat(document.documentElement.style.zoom);
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

export async function applyUiScale(scale: number): Promise<void> {
  if (typeof document === "undefined") return;
  const clamped = clampUiScale(scale);
  document.documentElement.dataset.uiScale = String(Math.round(clamped * 100));

  if (isTauri()) {
    try {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      await getCurrentWebview().setZoom(clamped);
      document.documentElement.style.zoom = "";
      document.documentElement.style.setProperty("--ui-css-zoom", "1");
      return;
    } catch {
      // Fallback to CSS zoom if WebView zoom is unavailable
    }
  }

  document.documentElement.style.zoom = clamped === 1 ? "" : String(clamped);
  document.documentElement.style.setProperty("--ui-css-zoom", clamped === 1 ? "1" : String(clamped));
}
