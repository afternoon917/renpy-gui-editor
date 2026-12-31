import {boxTop} from "./guiPosition";
import {
  getEffectiveSlotBorders,
  GUI_SLOT_META,
  guiPx,
  guiScale,
  hexWithOpacityToRgba,
  isSafeGuiImageUrl,
  parseCssColorToRgba,
  rgbaToCss,
  sanitizeSvgCode,
} from "./guiDesign";
import { buildZipBlob, slugifyBuildName } from "./projectHelpers";
import type {
  GeneratedGuiAsset,
  GuiBackgroundSpec,
  GuiBorderStyle,
  GuiPatternKind,
  GuiShadowSpec,
  GuiSlotId,
  GuiThemeSpec,
} from "./types";

interface SurfaceRenderOpts {
  width: number;
  height: number;
  padX?: number;
  padTop?: number;
  padBottom?: number;
  background: GuiBackgroundSpec;
  borderWidth: number;
  borderStyle: GuiBorderStyle;
  borderColor: string;
  borderRadius: number;
  shadow: GuiShadowSpec;
  pattern: GuiPatternKind;
  /** 720p 기준 고정 크기(패턴·그림자 여백)에 곱하는 배율 */
  scale: number;
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D 컨텍스트를 생성할 수 없습니다.");
  return { canvas, ctx };
}

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(";base64,");
  return idx >= 0 ? dataUrl.slice(idx + 8) : dataUrl;
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = dataUrlToBase64(base64);
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function traceRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function createFillStyle(
  ctx: CanvasRenderingContext2D,
  bg: GuiBackgroundSpec,
  x: number,
  y: number,
  w: number,
  h: number,
): string | CanvasGradient {
  const c1 = hexWithOpacityToRgba(bg.color, bg.opacity);
  if (bg.mode !== "gradient") return c1;
  const c2 = hexWithOpacityToRgba(bg.gradientEnd, bg.opacity);
  const rad = ((bg.gradientAngle - 90) * Math.PI) / 180;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const halfLen = (Math.abs(Math.cos(rad)) * w + Math.abs(Math.sin(rad)) * h) / 2;
  const grad = ctx.createLinearGradient(
    cx - Math.cos(rad) * halfLen,
    cy - Math.sin(rad) * halfLen,
    cx + Math.cos(rad) * halfLen,
    cy + Math.sin(rad) * halfLen,
  );
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  return grad;
}

function drawPatternOverlay(
  ctx: CanvasRenderingContext2D,
  pattern: GuiPatternKind,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  accentColor: string,
): void {
  if (pattern === "none") return;
  ctx.save();
  traceRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  if (pattern === "letter") {
    ctx.translate(x, y);
    ctx.strokeStyle = accentColor;
    ctx.globalAlpha = 0.16;
    for (let i = 14; i < h; i += 24) {
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, i, w, 1);
    }
    ctx.fillRect(26, 0, 1, h);
    ctx.globalAlpha = 0.78;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.setLineDash([]);
    ctx.translate(w - 28, h / 2);
    ctx.rotate(-0.2);
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-12, -8, 24, 16);
    ctx.beginPath();
    ctx.moveTo(-12, -8); ctx.lineTo(0, 1); ctx.lineTo(12, -8); ctx.stroke();
  } else if (pattern === "tide") {
    ctx.translate(x, y);
    ctx.fillStyle = accentColor;
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = 0.09 + i * 0.055;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let u = 0; u <= w + 2; u += 2) {
        ctx.lineTo(u, h - Math.min(32, h * 0.30) * (0.64 + 0.34 * Math.sin(12 * u / w + i * 2)));
      }
      ctx.lineTo(w, h); ctx.fill();
    }
    ctx.strokeStyle = accentColor;
    ctx.globalAlpha = 0.72;
    for (const [dx, dy, r] of [[18, 12, 3], [28, 21, 5], [39, 13, 2]]) {
      ctx.beginPath(); ctx.arc(w - dx, dy, r, 0, 2 * Math.PI); ctx.stroke();
    }
  } else if (pattern === "charcoal") {
    ctx.translate(x, y);
    ctx.strokeStyle = accentColor;
    // Deterministic dry brush marks, stable across re-renders and exports.
    for (let i = 0; i < 26; i++) {
      ctx.globalAlpha = 0.08 + (i % 4) * 0.07;
      const start = (i * 37 % 100) / 120 * w;
      const baseline = i % 2 ? h - 4 - i % 7 : 4 + i % 7;
      ctx.beginPath();
      for (let j = 0; j <= 32; j++) {
        ctx.lineTo(start + j * w / 135, baseline + Math.sin(i * 31 + j * 13) * 1.7);
      }
      ctx.stroke();
    }
  } else if (pattern === "glass") {
    const sheen = ctx.createLinearGradient(x, y, x, y + Math.max(24, h * 0.48));
    sheen.addColorStop(0, "rgba(255,255,255,0.22)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, Math.max(24, h * 0.48));
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + Math.max(6, radius), y + 1.5);
    ctx.lineTo(x + w - Math.max(6, radius), y + 1.5);
    ctx.stroke();
  } else if (pattern === "scanlines") {
    ctx.fillStyle = "rgba(255,255,255,0.055)";
    for (let sy = y; sy < y + h; sy += 4) {
      ctx.fillRect(x, sy, w, 1);
    }
  } else if (pattern === "dots") {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    for (let dy = y + 8; dy < y + h - 4; dy += 12) {
      for (let dx = x + 8; dx < x + w - 4; dx += 12) {
        ctx.beginPath();
        ctx.arc(dx, dy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "corner-frame") {
    const c = Math.min(18, Math.min(w, h) * 0.35);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    // top-left
    ctx.moveTo(x + 6, y + 6 + c);
    ctx.lineTo(x + 6, y + 6);
    ctx.lineTo(x + 6 + c, y + 6);
    // top-right
    ctx.moveTo(x + w - 6 - c, y + 6);
    ctx.lineTo(x + w - 6, y + 6);
    ctx.lineTo(x + w - 6, y + 6 + c);
    // bottom-left
    ctx.moveTo(x + 6, y + h - 6 - c);
    ctx.lineTo(x + 6, y + h - 6);
    ctx.lineTo(x + 6 + c, y + h - 6);
    // bottom-right
    ctx.moveTo(x + w - 6 - c, y + h - 6);
    ctx.lineTo(x + w - 6, y + h - 6);
    ctx.lineTo(x + w - 6, y + h - 6 - c);
    ctx.stroke();
  } else if (pattern === "double-line") {
    const inset = 6;
    if (w > inset * 4 && h > inset * 4) {
      ctx.strokeStyle = hexWithOpacityToRgba(accentColor, 0.48);
      ctx.lineWidth = 1.25;
      traceRoundedRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, Math.max(0, radius - inset));
      ctx.stroke();
    }
  }
  ctx.restore();
}

const motifs = new Map<string, string>();
export function motifBackground(pattern: GuiPatternKind, color: string): string | undefined {
  if (!["letter", "tide", "charcoal"].includes(pattern)) return;
  const key = pattern + color;
  if (!motifs.has(key)) {
    const {canvas, ctx} = makeCanvas(640, 100);
    drawPatternOverlay(ctx, pattern, 0, 0, 640, 100, 0, color);
    if (motifs.size >= 24) motifs.clear();
    motifs.set(key, 'url("' + canvas.toDataURL() + '")');
  }
  return motifs.get(key);
}

function renderSurfaceCanvas(opts: SurfaceRenderOpts): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(opts.width, opts.height);
  const k = opts.scale;
  const shPadX = opts.shadow.enabled ? Math.min(18 * k, Math.abs(opts.shadow.x) + opts.shadow.blur * 0.65) : 0;
  const shPadY = opts.shadow.enabled ? Math.min(18 * k, Math.abs(opts.shadow.y) + opts.shadow.blur * 0.65) : 0;
  const halfB = opts.borderStyle === "none" ? 0 : opts.borderWidth / 2;

  const left = Math.max(opts.padX ?? shPadX, halfB);
  const right = Math.max(opts.padX ?? shPadX, halfB);
  const top = Math.max(opts.padTop ?? shPadY * 0.85, halfB);
  const bottom = Math.max(opts.padBottom ?? shPadY * 1.1, halfB);
  const drawW = Math.max(4, canvas.width - left - right);
  const drawH = Math.max(4, canvas.height - top - bottom);

  ctx.save();
  if (opts.shadow.enabled) {
    ctx.shadowColor = opts.shadow.color;
    ctx.shadowOffsetX = opts.shadow.x;
    ctx.shadowOffsetY = opts.shadow.y;
    ctx.shadowBlur = opts.shadow.blur;
  }
  traceRoundedRect(ctx, left, top, drawW, drawH, opts.borderRadius);
  ctx.fillStyle = createFillStyle(ctx, opts.background, left, top, drawW, drawH);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.scale(k, k);
  drawPatternOverlay(ctx, opts.pattern, left / k, top / k, drawW / k, drawH / k, opts.borderRadius / k, opts.borderColor);
  ctx.restore();

  if (opts.borderWidth > 0 && opts.borderStyle !== "none") {
    ctx.save();
    ctx.strokeStyle = opts.borderColor;
    if (opts.borderStyle === "dashed") {
      ctx.lineWidth = opts.borderWidth;
      ctx.setLineDash([opts.borderWidth * 2.5, opts.borderWidth * 1.5]);
      traceRoundedRect(ctx, left, top, drawW, drawH, opts.borderRadius);
      ctx.stroke();
    } else if (opts.borderStyle === "double") {
      const outer = Math.max(1.5 * k, opts.borderWidth * 0.42);
      ctx.lineWidth = outer;
      traceRoundedRect(ctx, left, top, drawW, drawH, opts.borderRadius);
      ctx.stroke();
      const gap = outer + 2 * k;
      if (drawW > gap * 3 && drawH > gap * 3) {
        traceRoundedRect(ctx, left + gap, top + gap, drawW - gap * 2, drawH - gap * 2, Math.max(0, opts.borderRadius - gap));
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = opts.borderWidth;
      traceRoundedRect(ctx, left, top, drawW, drawH, opts.borderRadius);
      ctx.stroke();
    }
    ctx.restore();
  }

  return canvas;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 불러올 수 없습니다."));
    img.src = src;
  });
}

async function rasterizeOverrideToCanvas(
  spec: GuiThemeSpec,
  slotId: GuiSlotId,
  defaultW: number,
  defaultH: number,
): Promise<HTMLCanvasElement | null> {
  const ov = spec.slotOverrides[slotId];
  if (!ov || ov.mode === "css") return null;

  let srcUrl: string | null = null;
  if (ov.mode === "image" && ov.imageDataUrl) {
    if (!isSafeGuiImageUrl(ov.imageDataUrl)) throw new Error("원격 이미지 주소는 사용할 수 없습니다.");
    srcUrl = ov.imageDataUrl;
  } else if (ov.mode === "svg" && ov.svgCode) {
    const safe = sanitizeSvgCode(ov.svgCode, defaultW, defaultH);
    if (!safe.ok) throw new Error(safe.error);
    srcUrl = safe.dataUrl;
  }
  if (!srcUrl) return null;

  const img = await loadImage(srcUrl);
  const targetW = ov.mode === "image" && ov.naturalWidth ? ov.naturalWidth : defaultW;
  const targetH = ov.mode === "image" && ov.naturalHeight ? ov.naturalHeight : defaultH;
  const { canvas, ctx } = makeCanvas(Math.min(2560, targetW), Math.min(1440, targetH));
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function toGeneratedAsset(
  relPath: string,
  label: string,
  canvas: HTMLCanvasElement,
  slotId?: GuiSlotId,
  borders?: [number, number, number, number],
): GeneratedGuiAsset {
  const dataUrl = canvas.toDataURL("image/png");
  const base64 = dataUrlToBase64(dataUrl);
  const sizeBytes = Math.floor((base64.length * 3) / 4);
  return {
    relPath,
    slotId,
    label,
    width: canvas.width,
    height: canvas.height,
    dataUrl,
    base64,
    sizeBytes,
    borders,
  };
}

export function renderOverlayCanvas(width: number, height: number, bg: GuiBackgroundSpec,
  direction: "main" | "game", pattern: GuiPatternKind = "none", accent = "#ffffff"): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(width, height);
  const cSolid = hexWithOpacityToRgba(bg.color, bg.opacity);
  const cMid = hexWithOpacityToRgba(bg.mode === "gradient" ? bg.gradientEnd : bg.color, bg.opacity * 0.72);
  const cZero = hexWithOpacityToRgba(bg.color, 0);
  const grad = ctx.createLinearGradient(0, 0, direction === "main" ? width * 0.56 : width, 0);
  grad.addColorStop(0, cSolid);
  grad.addColorStop(direction === "main" ? 0.6 : 0.45, cMid);
  grad.addColorStop(1, direction === "main" ? cZero : hexWithOpacityToRgba(bg.gradientEnd, bg.opacity * 0.86));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  // Keep navigation clear on the left. Draw into the exported overlay itself.
  ctx.scale(width / 1280, height / 720);
  ctx.fillStyle = ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.64;
  if (pattern === "letter") {
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 7]);
    ctx.strokeRect(26, 26, 338, 668);
    ctx.setLineDash([]);
    ctx.translate(128, 120);
    ctx.rotate(-0.16);
    ctx.lineWidth = 4;
    ctx.strokeRect(-44, -29, 88, 58);
    ctx.beginPath();
    ctx.moveTo(-44, -29); ctx.lineTo(0, 2); ctx.lineTo(44, -29);
    ctx.moveTo(-44, 29); ctx.lineTo(-12, -5);
    ctx.moveTo(44, 29); ctx.lineTo(12, -5);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 3, 8, 0, 2 * Math.PI); ctx.fill();
  } else if (pattern === "tide") {
    for (let i = 0; i < 4; i++) {
      ctx.globalAlpha = 0.09 + i * 0.035;
      ctx.beginPath(); ctx.moveTo(0, 510 + i * 38);
      ctx.bezierCurveTo(240, 720 + i * 14, 400, 460 + i * 55, 800, 720);
      ctx.lineTo(0, 720); ctx.fill();
    }
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.55;
    for (const [x,y,r] of [[78,98,13],[118,140,22],[156,110,6],[149,76,4]]) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (pattern === "charcoal") {
    ctx.beginPath(); ctx.arc(114, 106, 40, 0, 2 * Math.PI); ctx.fill();
    ctx.globalAlpha = 0.36;
    for (let i = 0; i < 26; i++) {
      const x = i * 19;
      const h = 24 + 110 * Math.abs(Math.cos(i * 13));
      ctx.beginPath(); ctx.moveTo(x, 720); ctx.lineTo(x, 720 - h);
      for (let k = 1; k <= 15; k++) {
        const y = 720 - h + k * h / 16;
        ctx.moveTo(x - k * 1.4, y + 8); ctx.lineTo(x, y); ctx.lineTo(x + k * 1.4, y + 10);
      }
      ctx.stroke();
    }
  }
  return canvas;
}

function renderBarCanvas(w: number, h: number, color: string, radius: number, scale: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  traceRoundedRect(ctx, 0, 2 * scale, w, h - 4 * scale, radius);
  ctx.fillStyle = color;
  ctx.fill();
  return canvas;
}

function renderThumbCanvas(w: number, h: number, fill: string, border: string, scale: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  traceRoundedRect(ctx, scale, 2 * scale, w - 2 * scale, h - 4 * scale, Math.min(w, h) / 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5 * scale;
  ctx.stroke();
  return canvas;
}

/** Generates all 21+ standard Ren'Py GUI PNG assets (applying custom image/SVG slot overrides where set).
 * 사용자 이미지·SVG를 읽지 못하면 던집니다. onSlotError를 주면 알리고 CSS로 만든 이미지로 대신합니다(미리보기용). */
export async function renderAllGuiSkinPngs(
  spec: GuiThemeSpec,
  onSlotError?: (slotId: GuiSlotId, message: string) => void,
): Promise<GeneratedGuiAsset[]> {
  const W = spec.resolution.width;
  const H = spec.resolution.height;
  const px = (v: number) => guiPx(spec, v);
  const scale = guiScale(spec.resolution);
  const slotSize = (slotId: GuiSlotId) => GUI_SLOT_META.find((m) => m.id === slotId)!.getDefaultSize(spec);
  const assets: GeneratedGuiAsset[] = [];

  const getOverrideOr = async (
    slotId: GuiSlotId,
    defaultW: number,
    defaultH: number,
    fallback: () => HTMLCanvasElement,
  ): Promise<HTMLCanvasElement> => {
    try {
      const ov = await rasterizeOverrideToCanvas(spec, slotId, defaultW, defaultH);
      if (ov) return ov;
    } catch (e) {
      const label = GUI_SLOT_META.find((m) => m.id === slotId)?.label ?? slotId;
      const message = `${label}: ${e instanceof Error ? e.message : String(e)}`;
      if (!onSlotError) throw new Error(message);
      onSlotError(slotId, message);
    }
    return fallback();
  };

  // 1. Textbox & Phone Textbox
  const tbTotalH = Math.round(spec.textbox.height + spec.textbox.marginBottom);
  const tbCanvas = await getOverrideOr("textbox", W, tbTotalH, () =>
    renderSurfaceCanvas({
      scale,
      width: W,
      height: tbTotalH,
      padX: spec.textbox.marginX,
      padTop: spec.textbox.shadow.enabled ? Math.min(px(16), spec.textbox.shadow.blur * 0.6) : px(2),
      padBottom: Math.max(px(2), spec.textbox.marginBottom),
      background: spec.textbox.background,
      borderWidth: spec.textbox.borderWidth,
      borderStyle: spec.textbox.borderStyle,
      borderColor: spec.textbox.borderColor,
      borderRadius: spec.textbox.borderRadius,
      shadow: spec.textbox.shadow,
      pattern: spec.textbox.pattern,
    }),
  );
  assets.push(toGeneratedAsset("gui/textbox.png", "대사창", tbCanvas, "textbox"));

  const phoneTbH = Math.round(tbTotalH * 1.25);
  const phoneTbCanvas = renderSurfaceCanvas({
    scale,
    width: W,
    height: phoneTbH,
    padX: Math.round(spec.textbox.marginX * 0.5),
    padTop: px(8),
    padBottom: Math.max(px(2), spec.textbox.marginBottom),
    background: spec.textbox.background,
    borderWidth: spec.textbox.borderWidth,
    borderStyle: spec.textbox.borderStyle,
    borderColor: spec.textbox.borderColor,
    borderRadius: spec.textbox.borderRadius,
    shadow: spec.textbox.shadow,
    pattern: spec.textbox.pattern,
  });
  assets.push(toGeneratedAsset("gui/phone/textbox.png", "모바일 대사창", phoneTbCanvas));

  // 2. Namebox
  const nbSize = slotSize("namebox");
  const nbBorders = getEffectiveSlotBorders(spec, "namebox");
  const nbCanvas = await getOverrideOr("namebox", nbSize.width, nbSize.height, () =>
    renderSurfaceCanvas({
      scale,
      ...nbSize,
      padX: px(4),
      padTop: px(3),
      padBottom: px(4),
      background: spec.namebox.background,
      borderWidth: spec.namebox.borderWidth,
      borderStyle: spec.namebox.borderStyle,
      borderColor: spec.namebox.borderColor,
      borderRadius: spec.namebox.borderRadius,
      shadow: spec.namebox.shadow,
      pattern: spec.namebox.pattern,
    }),
  );
  assets.push(toGeneratedAsset("gui/namebox.png", "이름표", nbCanvas, "namebox", nbBorders));

  // 3. Choice buttons (idle / hover)
  const chBorders = getEffectiveSlotBorders(spec, "choice_idle");
  const chW = Math.max(px(300), Math.round(spec.choice.width));
  const chH = slotSize("choice_idle").height;
  const chIdleCanvas = await getOverrideOr("choice_idle", chW, chH, () =>
    renderSurfaceCanvas({
      scale,
      width: chW,
      height: chH,
      padX: px(6),
      padTop: px(4),
      padBottom: px(6),
      background: spec.choice.idle.background,
      borderWidth: spec.choice.idle.borderWidth,
      borderStyle: spec.choice.idle.borderStyle,
      borderColor: spec.choice.idle.borderColor,
      borderRadius: spec.choice.idle.borderRadius,
      shadow: spec.choice.idle.shadow,
      pattern: spec.choice.idle.pattern,
    }),
  );
  assets.push(toGeneratedAsset("gui/button/choice_idle_background.png", "선택지 (기본)", chIdleCanvas, "choice_idle", chBorders));

  const chHoverBorders = getEffectiveSlotBorders(spec, "choice_hover");
  const chHoverCanvas = await getOverrideOr("choice_hover", chW, chH, () =>
    renderSurfaceCanvas({
      scale,
      width: chW,
      height: chH,
      padX: px(6),
      padTop: px(4),
      padBottom: px(6),
      background: spec.choice.hover.background,
      borderWidth: spec.choice.hover.borderWidth,
      borderStyle: spec.choice.hover.borderStyle,
      borderColor: spec.choice.hover.borderColor,
      borderRadius: spec.choice.hover.borderRadius,
      shadow: spec.choice.hover.shadow,
      pattern: spec.choice.hover.pattern,
    }),
  );
  assets.push(toGeneratedAsset("gui/button/choice_hover_background.png", "선택지 (마우스를 올렸을 때)", chHoverCanvas, "choice_hover", chHoverBorders));

  // 4. Quick & generic buttons
  const qIdleBg = parseCssColorToRgba(spec.quickMenu.idleBg, { r: 0, g: 0, b: 0, a: 0 });
  const qHoverBg = parseCssColorToRgba(spec.quickMenu.hoverBg, { r: 56, g: 189, b: 248, a: 0.3 });
  assets.push(
    toGeneratedAsset(
      "gui/button/quick_idle_background.png",
      "빠른 메뉴 (기본)",
      renderSurfaceCanvas({
        scale,
        width: px(100),
        height: px(30),
        padX: px(1),
        padTop: px(1),
        padBottom: px(1),
        background: { mode: "solid", color: rgbaToCss({ ...qIdleBg, a: 1 }), gradientEnd: "#000000", gradientAngle: 90, opacity: qIdleBg.a },
        borderWidth: 0,
        borderStyle: "none",
        borderColor: "#00000000",
        borderRadius: spec.quickMenu.borderRadius,
        shadow: { enabled: false, x: 0, y: 0, blur: 0, color: "#00000000" },
        pattern: "none",
      }),
    ),
  );
  assets.push(
    toGeneratedAsset(
      "gui/button/quick_hover_background.png",
      "빠른 메뉴 (마우스를 올렸을 때)",
      renderSurfaceCanvas({
        scale,
        width: px(100),
        height: px(30),
        padX: px(1),
        padTop: px(1),
        padBottom: px(1),
        background: { mode: "solid", color: rgbaToCss({ ...qHoverBg, a: 1 }), gradientEnd: "#000000", gradientAngle: 90, opacity: qHoverBg.a },
        borderWidth: 0,
        borderStyle: "none",
        borderColor: "#00000000",
        borderRadius: spec.quickMenu.borderRadius,
        shadow: { enabled: false, x: 0, y: 0, blur: 0, color: "#00000000" },
        pattern: "none",
      }),
    ),
  );
  assets.push(
    toGeneratedAsset(
      "gui/button/idle_background.png",
      "기본 버튼 (기본)",
      renderSurfaceCanvas({
        scale,
        width: px(300),
        height: px(40),
        padX: px(2),
        padTop: px(2),
        padBottom: px(2),
        background: { ...spec.choice.idle.background, opacity: Math.min(0.45, spec.choice.idle.background.opacity) },
        borderWidth: 0,
        borderStyle: "none",
        borderColor: spec.palette.accent,
        borderRadius: Math.min(px(10), spec.choice.idle.borderRadius),
        shadow: { enabled: false, x: 0, y: 0, blur: 0, color: "#00000000" },
        pattern: "none",
      }),
    ),
  );
  assets.push(
    toGeneratedAsset(
      "gui/button/hover_background.png",
      "기본 버튼 (마우스를 올렸을 때)",
      renderSurfaceCanvas({
        scale,
        width: px(300),
        height: px(40),
        padX: px(2),
        padTop: px(2),
        padBottom: px(2),
        background: spec.choice.hover.background,
        borderWidth: Math.max(1, px(1)),
        borderStyle: "solid",
        borderColor: spec.palette.hover,
        borderRadius: Math.min(px(10), spec.choice.hover.borderRadius),
        shadow: { enabled: false, x: 0, y: 0, blur: 0, color: "#00000000" },
        pattern: "none",
      }),
    ),
  );

  // 5. Save Slot Buttons
  const slotSz = slotSize("slot_idle");
  const slotBorders = getEffectiveSlotBorders(spec, "slot_idle");
  const slotIdle = await getOverrideOr("slot_idle", slotSz.width, slotSz.height, () =>
    renderSurfaceCanvas({
      scale,
      ...slotSz,
      padX: px(4),
      padTop: px(4),
      padBottom: px(4),
      background: spec.frame.background,
      borderWidth: Math.max(1, Math.min(px(3), spec.frame.borderWidth)),
      borderStyle: spec.frame.borderStyle === "none" ? "solid" : spec.frame.borderStyle,
      borderColor: hexWithOpacityToRgba(spec.palette.idle, 0.55),
      borderRadius: Math.min(px(16), spec.frame.borderRadius),
      shadow: { enabled: false, x: 0, y: 0, blur: 0, color: "#00000000" },
      pattern: spec.frame.pattern,
    }),
  );
  assets.push(toGeneratedAsset("gui/button/slot_idle_background.png", "저장 슬롯 (기본)", slotIdle, "slot_idle", slotBorders));

  const slotHover = await getOverrideOr("slot_hover", slotSz.width, slotSz.height, () =>
    renderSurfaceCanvas({
      scale,
      ...slotSz,
      padX: px(4),
      padTop: px(4),
      padBottom: px(4),
      background: spec.choice.hover.background,
      borderWidth: Math.max(1, px(2)),
      borderStyle: "solid",
      borderColor: spec.palette.accent,
      borderRadius: Math.min(px(16), spec.frame.borderRadius),
      shadow: { enabled: true, x: 0, y: 0, blur: px(8), color: hexWithOpacityToRgba(spec.palette.accent, 0.45) },
      pattern: spec.frame.pattern,
    }),
  );
  assets.push(toGeneratedAsset("gui/button/slot_hover_background.png", "저장 슬롯 (마우스를 올렸을 때)", slotHover, "slot_hover", slotBorders));

  // 6. Frame, Notify, Skip
  const frameSize = slotSize("frame");
  const frameBorders = getEffectiveSlotBorders(spec, "frame");
  const frameCanvas = await getOverrideOr("frame", frameSize.width, frameSize.height, () =>
    renderSurfaceCanvas({
      scale,
      ...frameSize,
      padX: px(10),
      padTop: px(8),
      padBottom: px(12),
      background: spec.frame.background,
      borderWidth: spec.frame.borderWidth,
      borderStyle: spec.frame.borderStyle,
      borderColor: spec.frame.borderColor,
      borderRadius: spec.frame.borderRadius,
      shadow: spec.frame.shadow,
      pattern: spec.frame.pattern,
    }),
  );
  assets.push(toGeneratedAsset("gui/frame.png", "확인/일반 프레임", frameCanvas, "frame", frameBorders));

  const notifySize = slotSize("notify");
  const notifyBorders = getEffectiveSlotBorders(spec, "notify");
  const notifyCanvas = await getOverrideOr("notify", notifySize.width, notifySize.height, () =>
    renderSurfaceCanvas({
      scale,
      ...notifySize,
      padX: px(4),
      padTop: px(2),
      padBottom: px(4),
      background: spec.notify.background,
      borderWidth: spec.notify.borderWidth,
      borderStyle: spec.notify.borderWidth > 0 ? "solid" : "none",
      borderColor: spec.notify.borderColor,
      borderRadius: spec.notify.borderRadius,
      shadow: { enabled: true, x: 0, y: px(2), blur: px(6), color: "rgba(0,0,0,0.45)" },
      pattern: "none",
    }),
  );
  assets.push(toGeneratedAsset("gui/notify.png", "알림", notifyCanvas, "notify", notifyBorders));

  const skipCanvas = renderSurfaceCanvas({
    scale,
    width: px(240),
    height: px(44),
    padX: px(4),
    padTop: px(2),
    padBottom: px(4),
    background: spec.notify.background,
    borderWidth: spec.notify.borderWidth,
    borderStyle: spec.notify.borderWidth > 0 ? "solid" : "none",
    borderColor: spec.notify.borderColor,
    borderRadius: spec.notify.borderRadius,
    shadow: { enabled: false, x: 0, y: 0, blur: 0, color: "#00000000" },
    pattern: "none",
  });
  assets.push(toGeneratedAsset("gui/skip.png", "스킵 표시기", skipCanvas));

  // 7. Overlays (Main / Game / Confirm + Phone variants)
  const mainOv = await getOverrideOr("main_menu_overlay", W, H, () =>
    renderOverlayCanvas(W, H, spec.overlays.mainMenu, "main", spec.frame.pattern, spec.palette.accent),
  );
  assets.push(toGeneratedAsset("gui/overlay/main_menu.png", "메인 메뉴 배경", mainOv, "main_menu_overlay"));
  assets.push(toGeneratedAsset("gui/phone/overlay/main_menu.png", "모바일 메인 메뉴", mainOv));

  const gameOv = await getOverrideOr("game_menu_overlay", W, H, () =>
    renderOverlayCanvas(W, H, spec.overlays.gameMenu, "game"),
  );
  assets.push(toGeneratedAsset("gui/overlay/game_menu.png", "게임 메뉴 배경", gameOv, "game_menu_overlay"));
  assets.push(toGeneratedAsset("gui/phone/overlay/game_menu.png", "모바일 게임 메뉴", gameOv));

  const confirmOv = makeCanvas(W, H);
  confirmOv.ctx.fillStyle = spec.overlays.confirmColor;
  confirmOv.ctx.fillRect(0, 0, W, H);
  assets.push(toGeneratedAsset("gui/overlay/confirm.png", "확인 배경 딤", confirmOv.canvas));

  // 8. Bars & Horizontal Sliders
  assets.push(toGeneratedAsset("gui/bar/left.png", "게이지 채움", renderBarCanvas(px(350), px(36), spec.palette.accent, px(6), scale)));
  assets.push(toGeneratedAsset("gui/bar/right.png", "게이지 배경", renderBarCanvas(px(350), px(36), spec.palette.muted, px(6), scale)));
  assets.push(toGeneratedAsset("gui/slider/horizontal_idle_bar.png", "슬라이더 바(기본)", renderBarCanvas(px(350), px(30), spec.palette.muted, px(6), scale)));
  assets.push(toGeneratedAsset("gui/slider/horizontal_hover_bar.png", "슬라이더 바(마우스를 올렸을 때)", renderBarCanvas(px(350), px(30), spec.palette.hoverMuted, px(6), scale)));
  assets.push(toGeneratedAsset("gui/slider/horizontal_idle_thumb.png", "슬라이더 핸들(기본)", renderThumbCanvas(px(16), px(30), spec.palette.accent, "#ffffffaa", scale)));
  assets.push(toGeneratedAsset("gui/slider/horizontal_hover_thumb.png", "슬라이더 핸들(마우스를 올렸을 때)", renderThumbCanvas(px(16), px(30), spec.palette.hover, "#ffffff", scale)));

  return assets;
}

// ---------------------------------------------------------------------------
// Blueprint Layout Guide PNGs & Design Kit ZIP
// ---------------------------------------------------------------------------

export interface BlueprintGuideAsset {
  path: string;
  label: string;
  width: number;
  height: number;
  dataUrl: string;
  bytes: Uint8Array;
}

function drawDashedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  fill: string,
  label: string,
): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 5]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.font = "bold 16px system-ui, sans-serif";
  ctx.fillText(label, x + 10, Math.max(20, y + 22));
  ctx.restore();
}

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 100) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 100) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

function canvasToGuide(path: string, label: string, canvas: HTMLCanvasElement): BlueprintGuideAsset {
  const dataUrl = canvas.toDataURL("image/png");
  return {
    path,
    label,
    width: canvas.width,
    height: canvas.height,
    dataUrl,
    bytes: base64ToBytes(dataUrl),
  };
}

export function renderBlueprintGuideAssets(spec: GuiThemeSpec): BlueprintGuideAsset[] {
  const W = spec.resolution.width;
  const H = spec.resolution.height;
  const px = (v: number) => guiPx(spec, v);
  const out: BlueprintGuideAsset[] = [];

  // 00_FULL_STAGE_GUIDE.png
  {
    const { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, W, H);
    drawGrid(ctx, W, H);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 22px system-ui, sans-serif";
    ctx.fillText(`Ren'Py Studio GUI Blueprint — ${W}x${H} (${spec.name})`, 28, 40);
    ctx.font = "14px system-ui, sans-serif";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("포토샵/클립스튜디오/Figma에서 이 이미지를 밑그림 레이어로 올리고, 투명 배경 PNG로 내보내 재반입하세요.", 28, 64);

    // Notify guide
    drawDashedRect(ctx, px(24), px(90), px(620), px(48), "#fbbf24", "rgba(251,191,36,0.12)", `notify.png (${px(922)}x${px(48)}) 알림 영역`);

    // Choice guide
    const chX = (W - spec.choice.width) / 2;
    drawDashedRect(
      ctx,
      chX,
      Math.round(H * 0.28),
      spec.choice.width,
      px(52),
      "#c084fc",
      "rgba(192,132,252,0.16)",
      `choice_idle/hover (${spec.choice.width}x${px(52)})`,
    );

    // Textbox guide
    const tbY = boxTop(spec);
    const tbW = W - spec.textbox.marginX * 2;
    drawDashedRect(
      ctx,
      spec.textbox.marginX,
      tbY,
      tbW,
      spec.textbox.height,
      "#38bdf8",
      "rgba(56,189,248,0.16)",
      `textbox.png (${W}x${spec.textbox.height + spec.textbox.marginBottom}) — 본체 여백 ${spec.textbox.marginX}px`,
    );

    // Namebox guide
    drawDashedRect(
      ctx,
      spec.namebox.xOffset,
      tbY + spec.namebox.yOffset,
      px(300),
      px(48),
      "#f472b6",
      "rgba(244,114,182,0.22)",
      `namebox.png (x:${spec.namebox.xOffset}, y:${spec.namebox.yOffset})`,
    );

    // Dialogue safe area
    const dlgX = spec.textbox.marginX + spec.textbox.paddingLeft;
    const dlgW = Math.max(100, W - spec.textbox.marginX * 2 - spec.textbox.paddingLeft - spec.textbox.paddingRight);
    drawDashedRect(
      ctx,
      dlgX,
      tbY + spec.textbox.paddingTop,
      dlgW,
      Math.max(40, spec.textbox.height - spec.textbox.paddingTop - spec.textbox.paddingBottom),
      "#4ade80",
      "rgba(74,222,128,0.14)",
      `대사 안전 영역 (x:${dlgX}, w:${dlgW})`,
    );

    // Quick menu guide
    drawDashedRect(ctx, W * 0.28, H - 32, W * 0.44, 28, "#f8fafc", "rgba(255,255,255,0.08)", "Quick Menu");
    out.push(canvasToGuide("00_FULL_STAGE_GUIDE.png", "전체 대사 화면 가이드", canvas));
  }

  // 01_MAIN_MENU_GUIDE.png
  {
    const { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, W, H);
    drawGrid(ctx, W, H);
    drawDashedRect(ctx, 0, 0, Math.round(W * 0.34), H, "#38bdf8", "rgba(56,189,248,0.14)", `main_menu overlay (${W}x${H})`);
    drawDashedRect(
      ctx,
      spec.overlays.navigationXpos,
      Math.round(H * 0.28),
      260,
      Math.round(H * 0.46),
      "#f472b6",
      "rgba(244,114,182,0.16)",
      `Navigation (x:${spec.overlays.navigationXpos})`,
    );
    drawDashedRect(ctx, W - 460, H - 150, 420, 110, "#fbbf24", "rgba(251,191,36,0.12)", "Game Title & Version");
    out.push(canvasToGuide("01_MAIN_MENU_GUIDE.png", "메인 메뉴 가이드", canvas));
  }

  // 02_GAME_MENU_GUIDE.png
  {
    const { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, W, H);
    drawGrid(ctx, W, H);
    drawDashedRect(ctx, spec.overlays.navigationXpos, 100, 260, H - 160, "#f472b6", "rgba(244,114,182,0.14)", "Game Menu Nav");
    drawDashedRect(ctx, 340, 100, W - 380, H - 160, "#4ade80", "rgba(74,222,128,0.12)", "Save Slots / Prefs Content Area");
    out.push(canvasToGuide("02_GAME_MENU_GUIDE.png", "게임 메뉴 가이드", canvas));
  }

  // Individual slot templates with 9-Slice cutlines
  for (const meta of GUI_SLOT_META) {
    if (meta.id === "main_menu_overlay" || meta.id === "game_menu_overlay") continue;
    const sz = meta.getDefaultSize(spec);
    const { canvas, ctx } = makeCanvas(sz.width, sz.height);
    ctx.fillStyle = "rgba(15, 23, 42, 0.25)";
    ctx.fillRect(0, 0, sz.width, sz.height);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, sz.width - 2, sz.height - 2);

    if (meta.isNineSlice) {
      const [bl, bt, br, bb] = getEffectiveSlotBorders(spec, meta.id);
      ctx.strokeStyle = "#f472b6";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      // Vertical 9-slice guides
      ctx.beginPath();
      ctx.moveTo(bl + 0.5, 0);
      ctx.lineTo(bl + 0.5, sz.height);
      ctx.moveTo(sz.width - br - 0.5, 0);
      ctx.lineTo(sz.width - br - 0.5, sz.height);
      // Horizontal
      ctx.moveTo(0, bt + 0.5);
      ctx.lineTo(sz.width, bt + 0.5);
      ctx.moveTo(0, sz.height - bb - 0.5);
      ctx.lineTo(sz.width, sz.height - bb - 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px system-ui, sans-serif";
    ctx.fillText(`${meta.label} — ${meta.relPath} (${sz.width}x${sz.height})`, 10, Math.min(sz.height - 8, 22));
    out.push(canvasToGuide(meta.relPath, meta.label, canvas));
  }

  return out;
}

export function buildGuiDesignKitZip(spec: GuiThemeSpec, projectName: string): {
  blob: Blob;
  fileName: string;
  fileCount: number;
} {
  const guides = renderBlueprintGuideAssets(spec);
  const readme = [
    `# Ren'Py Studio 이미지 제작 가이드 (${projectName})`,
    `해상도: ${spec.resolution.width} x ${spec.resolution.height}`,
    `기준 프리셋: ${spec.name}`,
    ``,
    `## 사용 방법`,
    `1. 포토샵 / 클립스튜디오 / Figma / Canva 등에서 가이드 PNG를 밑그림 레이어로 불러옵니다.`,
    `2. 실제 디자인을 새 투명 레이어에 그린 뒤 밑그림 레이어를 끄고 PNG로 저장합니다.`,
    `3. Ren'Py Studio [에셋] 탭 → GUI 시안 → [편집] → [이미지] → [이미지 일괄 가져오기]로 파일을 한 번에 넣으면`,
    `   파일명(textbox.png, namebox.png, choice_idle_background.png 등)에 따라 각 화면 요소에 자동 배치됩니다.`,
    `4. 분홍 점선이 있는 이미지는 [이미지 분할선 편집]에서`,
    `   모서리가 찌그러지지 않게 경계선을 미세 조정할 수 있습니다.`,
    ``,
    `## 포함된 파일`,
    ...guides.map((g) => `- ${g.path} (${g.width}x${g.height}) — ${g.label}`),
    ``,
  ].join("\n");

  const entries = [
    { path: "README_GUIDE.txt", content: readme },
    ...guides.map((g) => ({ path: g.path, content: g.bytes })),
  ];
  const blob = buildZipBlob(entries);
  const fileName = `${slugifyBuildName(projectName || "renpy_game")}-gui-design-kit.zip`;
  return { blob, fileName, fileCount: entries.length };
}

export async function cropMockupToSlotImage(
  mockupDataUrl: string,
  rectNorm: { x: number; y: number; w: number; h: number },
  targetW: number,
  targetH: number,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(mockupDataUrl);
  const sx = Math.max(0, Math.round(rectNorm.x * img.naturalWidth));
  const sy = Math.max(0, Math.round(rectNorm.y * img.naturalHeight));
  const sw = Math.max(1, Math.min(img.naturalWidth - sx, Math.round(rectNorm.w * img.naturalWidth)));
  const sh = Math.max(1, Math.min(img.naturalHeight - sy, Math.round(rectNorm.h * img.naturalHeight)));
  const { canvas, ctx } = makeCanvas(targetW, targetH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return { dataUrl: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height };
}
