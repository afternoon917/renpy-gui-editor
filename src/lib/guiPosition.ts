import type { GuiThemeSpec } from "./types";
export type DragKind =
  | "textbox-height"
  | "textbox"
  | "namebox-move"
  | "dialogue-move"
  | "dialogue-width"
  | "choice-width"
  | "choice"
  | "notify"
  | "nav-x";
export const boxTop = (s: GuiThemeSpec) =>
  Math.round((s.resolution.height - s.textbox.height - s.textbox.marginBottom) * s.textbox.yalign);
export function position(s: GuiThemeSpec, kind: DragKind, dx: number, dy: number) {
  const { width: w, height: h } = s.resolution,
    t = s.textbox;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(Math.round(v), max));
  const top = boxTop(s);
  const width = w - 2 * t.marginX;
  const next = { ...s };
  let info = "";
  switch (kind) {
    case "textbox": {
      const max = Math.max(0, h - t.height - t.marginBottom);
      const y = clamp(top + dy, 0, max);
      next.textbox = { ...t, yalign: max ? y / max : 1 };
      info = "대사창 Y " + y;
      break;
    }
    case "textbox-height": {
      const height = clamp(
        t.height - dy,
        Math.max(100, t.paddingTop + t.paddingBottom + 32),
        h - t.marginBottom,
      );
      const rest = h - height - t.marginBottom;
      next.textbox = { ...t, height, yalign: rest ? clamp(top + t.height - height, 0, rest) / rest : 1 };
      info = "높이 " + height;
      break;
    }
    case "namebox-move": {
      const n = s.namebox,
        xOffset = clamp(n.xOffset + dx, 0, w - 100),
        yOffset = clamp(n.yOffset + dy, -top, h - top - 40);
      next.namebox = { ...n, xOffset, yOffset };
      info = "이름표 " + xOffset + ", " + yOffset;
      break;
    }
    case "dialogue-move": {
      const paddingLeft = clamp(t.paddingLeft + dx, 0, t.paddingRight + t.paddingLeft);
      const paddingTop = clamp(t.paddingTop + dy, 0, t.height - t.paddingBottom - 32);
      next.textbox = {
        ...t,
        paddingLeft,
        paddingRight: t.paddingRight + t.paddingLeft - paddingLeft,
        paddingTop,
      };
      info = "본문 " + paddingLeft + ", " + paddingTop;
      break;
    }
    case "dialogue-width": {
      const paddingRight = clamp(t.paddingRight - dx, 0, width - t.paddingLeft - 100);
      next.textbox = { ...t, paddingRight };
      info = "본문 너비 " + (width - paddingRight - t.paddingLeft);
      break;
    }
    case "choice-width":
    case "choice": {
      const c = s.choice;
      const size = clamp(c.width + (kind === "choice-width" ? dx * 2 : 0), Math.min(w, 200), w);
      const x = clamp(
        (c.x ?? w / 2) + (kind === "choice" ? dx : 0),
        Math.ceil(size / 2),
        Math.floor(w - size / 2),
      );
      const half = Math.min(
        h / 2,
        Math.ceil((s.typography.textSize * 1.6 + c.paddingY * 2) * 1.5 + c.spacing),
      );
      const y = clamp((c.y ?? h / 2) + (kind === "choice" ? dy : 0), half, h - half);
      next.choice = { ...c, width: size, x, y };
      info = kind === "choice" ? "선택지 " + x + ", " + y : "너비 " + size;
      break;
    }
    case "notify": {
      const x = clamp((s.notify.x ?? 18) + dx, 0, w - 200),
        y = clamp((s.notify.y ?? 45) + dy, 0, h - 55);
      next.notify = { ...s.notify, x, y };
      info = "알림 " + x + ", " + y;
      break;
    }
    case "nav-x": {
      const navigationXpos = clamp(s.overlays.navigationXpos + dx, 0, w - 160);
      next.overlays = { ...s.overlays, navigationXpos };
      info = "메뉴 X " + navigationXpos;
    }
  }
  return { next, info: info + " px" };
}
