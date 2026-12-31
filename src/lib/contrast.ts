/** Dark or white text for a solid `#rrggbb` background, whichever contrasts more. */
export function readableTextOn(hex: string): "#1f1f1f" | "#ffffff" {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return "#ffffff";
  const [r, g, b] = m.slice(1).map((h) => {
    const c = parseInt(h, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // #1f1f1f has luminance ~0.0137
  return (lum + 0.05) / 0.0637 > 1.05 / (lum + 0.05) ? "#1f1f1f" : "#ffffff";
}
