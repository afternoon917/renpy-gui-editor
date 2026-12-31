export const effects = {
  light: ["밝기", 0, 200, 110],
  contrast: ["대비", 0, 200, 115],
  saturation: ["채도", 0, 200, 120],
  warmth: ["색온도", -100, 100, 20],
  gamma: ["감마 × 100", 20, 300, 120],
  blur: ["가우시안 블러", 0, 60, 8],
  motion: ["모션 블러", 0, 100, 20],
  zoom: ["줌 블러", 0, 60, 12],
  wave: ["물결", 0, 20, 3],
  twirl: ["소용돌이", -360, 360, 75],
  split: ["RGB 분리", 0, 60, 8],
  vignette: ["비네팅", 0, 100, 45],
  pixel: ["픽셀화", 1, 128, 16],
  noise: ["필름 입자", 0, 100, 12],
  glitch: ["글리치", 0, 100, 40],
} as const;
export type EffectKind = keyof typeof effects;
export type ImageEffect = { kind: EffectKind; amount: number; enabled: boolean; angle: number };
export function effect(kind: EffectKind, amount: number = effects[kind][3]): ImageEffect {
  return { kind, amount, enabled: true, angle: 0 };
}
export const looks: Record<string, ImageEffect[]> = {
  새벽: [effect("warmth", -40), effect("light", 72), effect("saturation", 75)],
  노을: [effect("warmth", 60), effect("saturation", 130), effect("vignette", 30)],
  밤: [effect("light", 48), effect("warmth", -60), effect("vignette", 60)],
  회상: [effect("saturation", 35), effect("warmth", 32), effect("noise", 10)],
  공포: [effect("contrast", 145), effect("saturation", 45), effect("split"), effect("vignette", 75)],
  꿈: [effect("blur", 4), effect("gamma", 145), effect("zoom", 4)],
};
export function imageDefaults(width: number, height: number) {
  return {
    width,
    height,
    linked: true,
    rotation: 0,
    flip: false,
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
    cx: 0.5,
    cy: 0.5,
    stack: [] as ImageEffect[],
    format: "png",
  };
}
export type ImageEdit = ReturnType<typeof imageDefaults>;
const MAX_SIDE = 8192,
  MAX_PIXELS = 16777216;
/** 출력 한도를 넘는 원본은 비율을 유지한 채 한도 안으로 줄인 크기. 넘지 않으면 그대로. */
export function fitOutputSize(width: number, height: number) {
  const scale = Math.min(1, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)));
  if (!(scale < 1)) return { width, height };
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}
export function imageValid(e: ImageEdit) {
  return (
    [e.width, e.height].every((n) => Number.isInteger(n) && n > 0 && n <= MAX_SIDE) &&
    e.width * e.height <= MAX_PIXELS &&
    e.top + e.bottom < 100 &&
    e.left + e.right < 100
  );
}
const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
// Three separable running box filters approximate a Gaussian. Average premultiplied
// colors so transparent sprite pixels do not leave dark fringes.
function soften(src: Uint8ClampedArray, w: number, h: number, r: number) {
  const temp = new Uint8ClampedArray(src.length);
  function pass(
    input: Uint8ClampedArray,
    out: Uint8ClampedArray,
    cols: number,
    rows: number,
    dx: number,
    dy: number,
  ) {
    for (let y = 0; y < rows; y++) {
      let red = 0,
        green = 0,
        blue = 0,
        alpha = 0;
      function add(x: number, sign: number) {
        const j = y * dy + clamp(x, cols - 1) * dx;
        const a = input[j + 3] * sign;
        red += input[j] * a;
        green += input[j + 1] * a;
        blue += input[j + 2] * a;
        alpha += a;
      }
      for (let i = -r; i <= r; i++) add(i, 1);
      for (let x = 0; x < cols; x++) {
        const i = y * dy + x * dx;
        out[i] = red / (alpha || 1);
        out[i + 1] = green / (alpha || 1);
        out[i + 2] = blue / (alpha || 1);
        out[i + 3] = alpha / (2 * r + 1);
        add(x - r, -1);
        add(x + r + 1, 1);
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    pass(src, temp, w, h, 4, w * 4);
    pass(temp, src, h, w, w * 4, 4);
  }
}
export function processPixels(data: Uint8ClampedArray, w: number, h: number, edit: ImageEdit, scale: number) {
  const cx = edit.cx * w,
    cy = edit.cy * h,
    radius = Math.hypot(w, h) / 2;
  const at = (x: number, y: number) => (clamp(y, h - 1) * w + clamp(x, w - 1)) * 4;
  for (const { kind, amount: a, enabled, angle } of edit.stack) {
    if (!enabled) continue;
    if (kind === "blur") {
      if (a) soften(data, w, h, Math.max(1, Math.round(a * scale)));
      continue;
    }
    const input = data.slice();
    const theta = (angle * Math.PI) / 180;
    const size = Math.max(1, Math.round(a * scale));
    let seed = 913;
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    for (let y = 0; y < h; y++) {
      const stripe = Math.sin(Math.floor((y / h) * 80) * 36.7);
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4,
          dx = x - cx,
          dy = y - cy;
        let j = i;
        switch (kind) {
          case "wave":
            j = at(x + (Math.sin((y / h) * 8 * Math.PI) * a * w) / 100, y);
            break;
          case "twirl": {
            const t = ((a * Math.PI) / 180) * Math.max(0, 1 - Math.hypot(dx, dy) / radius) ** 2;
            j = at(cx + dx * Math.cos(t) - dy * Math.sin(t), cy + dx * Math.sin(t) + dy * Math.cos(t));
            break;
          }
          case "pixel":
            j = at(x - (x % size) + Math.floor(size / 2), y - (y % size) + Math.floor(size / 2));
            break;
          case "glitch":
            if (Math.abs(stripe) > 1 - a / 300) j = at(x + (stripe * w * a) / 800, y);
            break;
          case "motion":
          case "zoom": {
            if (!a) continue;
            let red = 0,
              green = 0,
              blue = 0,
              alpha = 0;
            const n = scale < 1 ? 12 : 32;
            for (let k = 0; k < n; k++) {
              const t = k / (n - 1);
              const p =
                kind === "zoom"
                  ? at(x - (dx * t * a) / 100, y - (dy * t * a) / 100)
                  : at(x + (t - 0.5) * size * Math.cos(theta), y + (t - 0.5) * size * Math.sin(theta));
              const z = input[p + 3];
              red += input[p] * z;
              green += input[p + 1] * z;
              blue += input[p + 2] * z;
              alpha += z;
            }
            data[i] = red / (alpha || 1);
            data[i + 1] = green / (alpha || 1);
            data[i + 2] = blue / (alpha || 1);
            data[i + 3] = alpha / n;
            continue;
          }
        }
        const noise = kind === "noise" ? (random() - 0.5) * a : 0;
        const gray =
          kind === "saturation" ? input[i] * 0.2126 + input[i + 1] * 0.7152 + input[i + 2] * 0.0722 : 0;
        for (let c = 0; c < 3; c++) {
          let v = input[j + c];
          switch (kind) {
            case "light":
              v *= a / 100;
              break;
            case "contrast":
              v = ((v - 128) * a) / 100 + 128;
              break;
            case "saturation":
              v = gray + ((v - gray) * a) / 100;
              break;
            case "gamma":
              v = 255 * (v / 255) ** (100 / a);
              break;
            case "warmth":
              v += a * (1 - c) * 0.65;
              break;
            case "vignette":
              v *= 1 - (Math.min(1, (dx * dx + dy * dy) / (radius * radius)) * a) / 100;
              break;
            case "split":
              v = input[at(x + (1 - c) * a * scale, y) + c];
              break;
          }
          data[i + c] = v + noise;
        }
        data[i + 3] = input[j + 3];
      }
    }
  }
  return data;
}
export function rasterize(img: HTMLImageElement, e: ImageEdit, preview: boolean) {
  const scale = preview ? Math.min(1, 840 / e.width, 640 / e.height) : 1;
  const canvas = document.createElement("canvas");
  const w = (canvas.width = Math.max(1, Math.round(e.width * scale))),
    h = (canvas.height = Math.max(1, Math.round(e.height * scale)));
  const ctx = canvas.getContext("2d")!;
  if (!preview && e.format === "jpeg") {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.translate(w / 2, h / 2);
  if (e.flip) ctx.scale(-1, 1);
  ctx.rotate((e.rotation * Math.PI) / 180);
  const [dw, dh] = e.rotation % 180 ? [h, w] : [w, h];
  const sx = img.naturalWidth / 100,
    sy = img.naturalHeight / 100;
  ctx.drawImage(
    img,
    e.left * sx,
    e.top * sy,
    (100 - e.left - e.right) * sx,
    (100 - e.top - e.bottom) * sy,
    -dw / 2,
    -dh / 2,
    dw,
    dh,
  );
  return { canvas, scale };
}
