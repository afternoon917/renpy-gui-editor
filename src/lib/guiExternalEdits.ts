import { cloneGuiSpec, compileGuiDefines, guiScale } from "./guiDesign";
import { extractDefine } from "./projectHelpers";
import type { GuiDefineEntry, GuiThemeSpec } from "./types";

type Setter<T> = (spec: GuiThemeSpec, value: T) => void;

const TEXT_KEYS: Record<string, Setter<string>> = {
  "gui.accent_color": (s, v) => { s.palette.accent = v; },
  "gui.hover_color": (s, v) => { s.palette.hover = v; },
  "gui.idle_color": (s, v) => { s.palette.idle = v; },
  "gui.idle_small_color": (s, v) => { s.palette.idleSmall = v; },
  "gui.selected_color": (s, v) => { s.palette.selected = v; },
  "gui.insensitive_color": (s, v) => { s.palette.insensitive = v; },
  "gui.muted_color": (s, v) => { s.palette.muted = v; },
  "gui.hover_muted_color": (s, v) => { s.palette.hoverMuted = v; },
  "gui.text_color": (s, v) => { s.palette.text = v; },
  "gui.interface_text_color": (s, v) => { s.palette.interfaceText = v; },
  "gui.main_menu_text_color": (s, v) => { s.palette.mainMenuText = v; },
  "gui.text_font": (s, v) => { s.typography.textFont = v; },
  "gui.name_text_font": (s, v) => { s.typography.nameFont = v; },
  "gui.interface_text_font": (s, v) => { s.typography.interfaceFont = v; },
  "gui.choice_button_text_idle_color": (s, v) => { s.choice.idle.textColor = v; },
  "gui.choice_button_text_hover_color": (s, v) => { s.choice.hover.textColor = v; },
  "gui.quick_button_text_idle_color": (s, v) => { s.quickMenu.idleColor = v; },
  "gui.quick_button_text_selected_color": (s, v) => { s.quickMenu.selectedColor = v; },
};

const NUMBER_KEYS: Record<string, Setter<number>> = {
  "gui.text_size": (s, v) => { s.typography.textSize = v; },
  "gui.name_text_size": (s, v) => { s.typography.nameSize = v; },
  "gui.interface_text_size": (s, v) => { s.typography.interfaceSize = v; },
  "gui.label_text_size": (s, v) => { s.typography.labelSize = v; },
  "gui.notify_text_size": (s, v) => { s.typography.notifySize = v; },
  "gui.title_text_size": (s, v) => { s.typography.titleSize = v; },
  "gui.textbox_height": (s, v) => { s.textbox.height = v - s.textbox.marginBottom; },
  "gui.textbox_yalign": (s, v) => { s.textbox.yalign = v; },
  "gui.name_xpos": (s, v) => { s.namebox.xOffset = v; },
  "gui.name_ypos": (s, v) => { s.namebox.yOffset = v; },
  "gui.dialogue_ypos": (s, v) => { s.textbox.paddingTop = v; },
  // 폭은 시작 위치를 기준으로 계산되므로 xpos를 먼저 반영한다.
  "gui.dialogue_xpos": (s, v) => {
    const delta = v - s.textbox.marginX - s.textbox.paddingLeft;
    s.textbox.paddingLeft += delta;
    s.textbox.paddingRight -= delta;
  },
  "gui.dialogue_width": (s, v) => {
    s.textbox.paddingRight = s.resolution.width - s.textbox.marginX * 2 - s.textbox.paddingLeft - v;
  },
  "gui.choice_button_width": (s, v) => { s.choice.width = v; },
  "gui.choice_spacing": (s, v) => { s.choice.spacing = v; },
  "gui.quick_button_text_size": (s, v) => { s.quickMenu.fontSize = v; },
  "gui.navigation_xpos": (s, v) => { s.overlays.navigationXpos = v; },
  "gui.navigation_spacing": (s, v) => { s.overlays.navigationSpacing = v; },
  "gui.notify_ypos": (s, v) => { s.notify.y = v; },
};

type Value = { kind: "text"; value: string } | { kind: "number"; value: number } | { kind: "raw"; value: string };

/** 문자열 밖의 # 뒤를 떼어 낸다. */
function stripComment(rhs: string): string {
  return (rhs.match(/^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^#"'])*/)?.[0] || rhs).trim();
}

function parseRhs(rhs: string): Value {
  const raw = stripComment(rhs);
  const text = raw.match(/^(["'])((?:\\.|(?!\1).)*)\1$/);
  if (text && !text[2].includes("\\")) return { kind: "text", value: text[2] };
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return { kind: "number", value: Number(raw) };
  return { kind: "raw", value: raw.replace(/\s+/g, "") };
}

function sameRhs(a: string, b: string): boolean {
  const x = parseRhs(a);
  const y = parseRhs(b);
  if (x.kind !== y.kind) return false;
  if (x.kind === "number" && y.kind === "number") return Math.abs(x.value - y.value) < 1e-6;
  const xs = String(x.value);
  const ys = String(y.value);
  return xs === ys || (xs.startsWith("#") && xs.toLowerCase() === ys.toLowerCase());
}

export function defineMap(spec: GuiThemeSpec): Record<string, string> {
  return Object.fromEntries(compileGuiDefines(spec).map((d) => [d.key, d.rhs]));
}

/** gui.rpy에서 읽은 원래 식을 뺀, 시안의 값만으로 만든 변수 */
function plainMap(spec: GuiThemeSpec): Record<string, string> {
  return defineMap({ ...spec, sourceDefines: undefined });
}

/** `define gui.x = gui.y`를 따라간 최종 값. 단순한 값으로 끝나지 않으면 null. */
function resolveReference(guiRpy: string, rhs: string): string | null {
  let raw: string | null = stripComment(rhs);
  for (let depth = 0; depth < 8 && raw !== null && /^gui\.\w+$/.test(raw); depth += 1) raw = extractDefine(guiRpy, raw);
  return raw !== null && parseRhs(raw).kind !== "raw" ? raw : null;
}

/**
 * gui.rpy에 쓸 변수 목록. 원래 식을 앱이 값으로 바꿔 쓴 뒤 시안을 처음 값으로 되돌리면
 * 파일에 그 식이 더는 없으므로, 생략하지 않고 값을 다시 쓴다.
 */
export function definesToApply(
  spec: GuiThemeSpec,
  guiRpy: string,
  applied: Record<string, string>,
): GuiDefineEntry[] {
  const defines = compileGuiDefines(spec);
  const kept = new Set(defines.map((d) => d.key));
  let written: Record<string, string> = {};
  try {
    written = JSON.parse(applied.defines ?? "{}") as Record<string, string>;
  } catch {
    // 기록이 깨졌으면 직접 고친 값일 수 있으므로 건드리지 않는다.
  }
  for (const [key, { rhs, auto }] of Object.entries(spec.sourceDefines ?? {})) {
    const disk = extractDefine(guiRpy, key);
    if (kept.has(key) || written[key] === undefined || disk === null || disk === rhs) continue;
    if (sameRhs(disk, written[key])) defines.push({ key, rhs: auto });
  }
  return defines;
}

/** v0.3.4까지는 해상도와 관계없이 720p 치수로 계산하던 분할선 */
const RESCALED_BORDER_KEYS = [
  "gui.choice_button_borders",
  "gui.confirm_frame_borders",
  "gui.notify_frame_borders",
  "gui.slot_button_borders",
];

/**
 * 마지막으로 gui.rpy에 쓴 값. 예전 저장본에는 기록이 없으므로, 모든 항목이 같은 리비전으로
 * 적용되어 저장 시안과 파일이 같았다고 볼 수 있을 때만 시안에서 되살린다.
 */
export function lastAppliedDefines(
  applied: Record<string, string>,
  savedSpec: GuiThemeSpec,
): Record<string, string> | null {
  if (!applied.variables) return null;
  if (applied.defines) {
    try {
      return JSON.parse(applied.defines) as Record<string, string>;
    } catch {
      return null;
    }
  }
  const same = (["images", "styles"] as const).every((k) => !applied[k] || applied[k] === applied.variables);
  if (!same) return null;
  const rebuilt = defineMap(savedSpec);
  if (guiScale(savedSpec.resolution) !== 1) for (const key of RESCALED_BORDER_KEYS) delete rebuilt[key];
  return rebuilt;
}

export interface ExternalGuiMerge {
  spec: GuiThemeSpec;
  /** 시안에 반영한 키 */
  merged: string[];
  /** 시안에서도 바꾸었거나 옮길 수 없어, 다시 적용하면 덮어쓰게 되는 키 */
  skipped: string[];
}

/** 마지막 적용 이후 gui.rpy에서 직접 바꾼 값만 시안에 합친다. 시안에서도 바꾼 값은 시안을 유지한다. */
export function mergeExternalGuiEdits(
  spec: GuiThemeSpec,
  guiRpy: string,
  lastApplied: Record<string, string>,
): ExternalGuiMerge {
  const current = defineMap(spec);
  // 원래 식을 두려고 생략한 키도 앱이 값으로 쓴 적이 있으면 비교한다.
  for (const [key, rhs] of Object.entries(plainMap(spec))) if (key in lastApplied) current[key] ??= rhs;
  let next = spec;
  const merged: string[] = [];
  const skipped: string[] = [];
  const setField = (target: GuiThemeSpec, key: string, rhs: string) => {
    const parsed = parseRhs(rhs);
    if (parsed.kind === "text") TEXT_KEYS[key]?.(target, parsed.value);
    else if (parsed.kind === "number") NUMBER_KEYS[key]?.(target, parsed.value);
  };
  // 파일의 식을 기준으로 기억해, 이 변수를 가리키는 다른 변수의 참조가 끊기지 않게 한다.
  const rebase = (target: GuiThemeSpec, key: string, rhs: string) => {
    target.sourceDefines = { ...target.sourceDefines, [key]: { rhs, auto: plainMap(target)[key] } };
  };
  const accept = (trial: GuiThemeSpec, key: string, disk: string): boolean => {
    const { height, paddingLeft, paddingRight } = trial.textbox;
    if (height <= 0 || paddingLeft < 0 || paddingRight < 0) return false;
    // 다시 컴파일한 값이 파일과 같거나, 파일의 식을 그대로 두는 키여야 온전히 옮겨진 것이다.
    const compiled = defineMap(trial)[key];
    return compiled === undefined || sameRhs(compiled, disk);
  };
  // dialogue_xpos가 dialogue_width보다 먼저 오는 compileGuiDefines 순서를 따른다.
  for (const key of Object.keys(current)) {
    const before = lastApplied[key];
    if (before === undefined) continue;
    // 같은 키가 여러 번 있으면 게임에 적용되고 앱이 고쳐 쓰는 마지막 정의를 본다.
    const disk = extractDefine(guiRpy, key);
    if (disk === null || sameRhs(disk, before) || sameRhs(disk, current[key])) continue;
    if (!sameRhs(current[key], before)) {
      skipped.push(key);
      continue;
    }
    const byField = cloneGuiSpec(next);
    setField(byField, key, disk);
    // 시안에 대응하는 항목이 없는 값은 gui.rpy에서 읽은 원래 식으로 보존한다.
    const bySource = cloneGuiSpec(next);
    rebase(bySource, key, disk);
    const trial = [byField, bySource].find((t) => accept(t, key, disk));
    if (trial) {
      if (trial === byField) rebase(trial, key, disk);
      next = trial;
      merged.push(key);
    } else skipped.push(key);
  }
  // 식은 그대로지만 가리키는 변수가 바뀐 키: 참조를 남기고 시안의 값만 따라가게 한다.
  for (const [key, rhs] of Object.entries(current)) {
    const disk = extractDefine(guiRpy, key);
    if (disk === null || lastApplied[key] === undefined || !/^gui\.\w+$/.test(stripComment(disk))) continue;
    if (!sameRhs(disk, lastApplied[key]) || !sameRhs(disk, rhs)) continue;
    const value = resolveReference(guiRpy, disk);
    if (value === null || sameRhs(plainMap(next)[key], value)) continue;
    const trial = cloneGuiSpec(next);
    setField(trial, key, value);
    if (!sameRhs(plainMap(trial)[key], value)) continue;
    rebase(trial, key, disk);
    if (accept(trial, key, disk)) next = trial;
  }
  return { spec: next, merged, skipped };
}

/** 두 시안에서 달라진 말단 경로. 연속 조작이 같은 컨트롤인지 가르는 키로 쓴다. */
export function changedSpecPaths(a: unknown, b: unknown, path = ""): string[] {
  if (Object.is(a, b)) return [];
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return [path];
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return Array.from(new Set([...Object.keys(left), ...Object.keys(right)]))
    .sort()
    .flatMap((k) => changedSpecPaths(left[k], right[k], path ? `${path}.${k}` : k));
}
