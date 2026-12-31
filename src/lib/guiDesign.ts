import type {
  CssDiagnostic,
  GuiBackgroundSpec,
  GuiBorderStyle,
  GuiDefineEntry,
  GuiPatternKind,
  GuiShadowSpec,
  GuiSlotId,
  GuiSlotOverride,
  GuiSourceDefine,
  GuiThemeSpec,
} from "./types";
import { extractDefine } from "./projectHelpers";

/** 모든 기본 프리셋과 고정 에셋 크기의 기준 화면 */
const BASE_WIDTH = 1280;
const BASE_HEIGHT = 720;

/** 기준 화면에 대한 배율. 세로 화면에서 글자와 여백이 폭을 넘지 않게 좁은 쪽을 따릅니다. */
export function guiScale({ width, height }: GuiThemeSpec["resolution"]): number {
  return Math.min(width / BASE_WIDTH, height / BASE_HEIGHT);
}

/** 1280x720 기준 픽셀 값을 시안 해상도에 맞춥니다. */
export function guiPx(spec: GuiThemeSpec, value: number): number {
  return Math.round(value * guiScale(spec.resolution));
}

export interface GuiSlotMeta {
  id: GuiSlotId;
  label: string;
  relPath: string;
  isNineSlice: boolean;
  description: string;
  getDefaultSize: (spec: GuiThemeSpec) => { width: number; height: number };
  aliases: string[];
}

export const GUI_SLOT_META: GuiSlotMeta[] = [
  {
    id: "textbox",
    label: "대사창",
    relPath: "gui/textbox.png",
    isNineSlice: false,
    description: "게임 하단 대화창 이미지 (Image)",
    getDefaultSize: (s) => ({ width: s.resolution.width, height: s.textbox.height }),
    aliases: ["textbox", "dialog", "dialogue", "dialogue_box", "textbox_bg"],
  },
  {
    id: "namebox",
    label: "이름표",
    relPath: "gui/namebox.png",
    isNineSlice: true,
    description: "화자 이름 배경 (9-Slice Frame)",
    getDefaultSize: (s) => ({ width: guiPx(s, 300), height: guiPx(s, 48) }),
    aliases: ["namebox", "name_box", "nameplate", "speaker_box"],
  },
  {
    id: "choice_idle",
    label: "선택지 (기본)",
    relPath: "gui/button/choice_idle_background.png",
    isNineSlice: true,
    description: "메뉴 선택지 기본 상태 (9-Slice Frame)",
    getDefaultSize: (s) => ({ width: s.choice.width, height: guiPx(s, 52) }),
    aliases: ["choice_idle_background", "choice_idle", "choice_bg", "choice"],
  },
  {
    id: "choice_hover",
    label: "선택지 (마우스를 올렸을 때)",
    relPath: "gui/button/choice_hover_background.png",
    isNineSlice: true,
    description: "메뉴 선택지 마우스 호버 상태 (9-Slice Frame)",
    getDefaultSize: (s) => ({ width: s.choice.width, height: guiPx(s, 52) }),
    aliases: ["choice_hover_background", "choice_hover", "choice_selected"],
  },
  {
    id: "frame",
    label: "확인/일반 프레임",
    relPath: "gui/frame.png",
    isNineSlice: true,
    description: "확인 팝업 및 일반 창 프레임 (9-Slice Frame)",
    getDefaultSize: (s) => ({ width: guiPx(s, 600), height: guiPx(s, 250) }),
    aliases: ["frame", "confirm_frame", "popup_frame", "window_frame"],
  },
  {
    id: "notify",
    label: "알림",
    relPath: "gui/notify.png",
    isNineSlice: true,
    description: "상단 알림 메시지 배경 (9-Slice Frame)",
    getDefaultSize: (s) => ({ width: guiPx(s, 922), height: guiPx(s, 48) }),
    aliases: ["notify", "toast", "notification"],
  },
  {
    id: "main_menu_overlay",
    label: "메인 메뉴 배경",
    relPath: "gui/overlay/main_menu.png",
    isNineSlice: false,
    description: "메인 메뉴 좌측/전체 반투명 오버레이",
    getDefaultSize: (s) => ({ width: s.resolution.width, height: s.resolution.height }),
    aliases: ["main_menu_overlay", "overlay_main_menu", "main_menu"],
  },
  {
    id: "game_menu_overlay",
    label: "게임 메뉴 배경",
    relPath: "gui/overlay/game_menu.png",
    isNineSlice: false,
    description: "세이브/로드/환경설정 배경 오버레이",
    getDefaultSize: (s) => ({ width: s.resolution.width, height: s.resolution.height }),
    aliases: ["game_menu_overlay", "overlay_game_menu", "game_menu"],
  },
  {
    id: "slot_idle",
    label: "저장 슬롯 (기본)",
    relPath: "gui/button/slot_idle_background.png",
    isNineSlice: true,
    description: "저장 슬롯 버튼 기본 상태 (9-Slice Frame)",
    getDefaultSize: (s) => ({ width: guiPx(s, 276), height: guiPx(s, 206) }),
    aliases: ["slot_idle_background", "slot_idle", "save_slot"],
  },
  {
    id: "slot_hover",
    label: "저장 슬롯 (마우스를 올렸을 때)",
    relPath: "gui/button/slot_hover_background.png",
    isNineSlice: true,
    description: "저장 슬롯 버튼 호버 상태 (9-Slice Frame)",
    getDefaultSize: (s) => ({ width: guiPx(s, 276), height: guiPx(s, 206) }),
    aliases: ["slot_hover_background", "slot_hover", "save_slot_hover"],
  },
];

export const PATTERN_OPTIONS: { id: GuiPatternKind; label: string }[] = [
  { id: "none", label: "없음" },
  { id: "letter", label: "편지지 · 봉투" },
  { id: "tide", label: "파도 · 물방울" },
  { id: "charcoal", label: "목탄 · 스케치" },
  { id: "glass", label: "글래스 광택" },
  { id: "scanlines", label: "스캔라인" },
  { id: "dots", label: "도트 패턴" },
  { id: "corner-frame", label: "코너 브래킷" },
  { id: "double-line", label: "이중 내부선" },
];

export const BORDER_STYLE_OPTIONS: { id: GuiBorderStyle; label: string }[] = [
  { id: "solid", label: "실선 (solid)" },
  { id: "dashed", label: "점선 (dashed)" },
  { id: "double", label: "이중선 (double)" },
  { id: "none", label: "없음 (none)" },
];

export const SAMPLE_SVG_TEMPLATES: { id: string; label: string; slotHint: GuiSlotId; code: string }[] = [
  {
    id: "cyber-cutout",
    label: "사이버 컷아웃 대사창",
    slotHint: "textbox",
    code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 200" width="1280" height="200">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#07111f" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="#140c29" stop-opacity="0.92"/>
    </linearGradient>
  </defs>
  <polygon points="48,14 1232,14 1252,34 1252,186 28,186 28,34" fill="url(#bg)" stroke="#22d3ee" stroke-width="3"/>
  <polyline points="42,52 42,26 78,26" fill="none" stroke="#f472b6" stroke-width="3"/>
  <polyline points="1238,148 1238,174 1202,174" fill="none" stroke="#f472b6" stroke-width="3"/>
  <line x1="88" y1="22" x2="260" y2="22" stroke="#22d3ee" stroke-width="2" stroke-opacity="0.55"/>
</svg>`,
  },
  {
    id: "gothic-corner",
    label: "고딕 코너 프레임",
    slotHint: "frame",
    code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 250" width="600" height="250">
  <rect x="8" y="8" width="584" height="234" rx="10" fill="#18121f" fill-opacity="0.94" stroke="#d4af37" stroke-width="3"/>
  <rect x="18" y="18" width="564" height="214" rx="6" fill="none" stroke="#d4af37" stroke-opacity="0.55" stroke-width="1.5"/>
  <path d="M18 46 L46 18 M582 46 L554 18 M18 204 L46 232 M582 204 L554 232" stroke="#f3d97b" stroke-width="2.5"/>
  <circle cx="300" cy="18" r="5" fill="#f3d97b"/>
  <circle cx="300" cy="232" r="5" fill="#f3d97b"/>
</svg>`,
  },
  {
    id: "ribbon-namebox",
    label: "리본형 이름표",
    slotHint: "namebox",
    code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 48" width="300" height="48">
  <defs>
    <linearGradient id="rib" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#f472b6"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
  </defs>
  <polygon points="14,4 286,4 298,24 286,44 14,44 2,24" fill="url(#rib)" stroke="#fff5f9" stroke-width="2"/>
  <line x1="28" y1="10" x2="272" y2="10" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1.5"/>
</svg>`,
  },
  {
    id: "sparkle-choice",
    label: "스파클 선택지 버튼",
    slotHint: "choice_idle",
    code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 790 52" width="790" height="52">
  <rect x="4" y="4" width="782" height="44" rx="22" fill="#fff7fb" fill-opacity="0.93" stroke="#ec4899" stroke-width="2"/>
  <polygon points="34,26 40,20 46,26 40,32" fill="#ec4899"/>
  <polygon points="744,26 750,20 756,26 750,32" fill="#ec4899"/>
</svg>`,
  },
];

const NO_SHADOW: GuiShadowSpec = {
  enabled: false,
  x: 0,
  y: 4,
  blur: 14,
  color: "rgba(0, 0, 0, 0.45)",
};

export function cloneGuiSpec(spec: GuiThemeSpec): GuiThemeSpec {
  return JSON.parse(JSON.stringify(spec)) as GuiThemeSpec;
}

const originalPresets: GuiThemeSpec[] = [
  {
    version: 1,
    name: "미드나잇 글래스",
    presetId: "midnight-glass",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#38bdf8",
      hover: "#7dd3fc",
      idle: "#94a3b8",
      idleSmall: "#cbd5e1",
      selected: "#ffffff",
      insensitive: "#64748b80",
      muted: "#0f2c44",
      hoverMuted: "#174263",
      text: "#f1f5f9",
      interfaceText: "#e2e8f0",
      mainMenuText: "#f8fafc",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 24,
      nameSize: 28,
      interfaceSize: 24,
      labelSize: 28,
      notifySize: 18,
      titleSize: 54,
      lineHeight: 1.35,
      textShadow: { enabled: true, x: 1, y: 1, blur: 3, color: "#000000cc" },
    },
    textbox: {
      height: 196,
      yalign: 1,
      marginX: 48,
      marginBottom: 18,
      paddingTop: 48,
      paddingRight: 52,
      paddingBottom: 24,
      paddingLeft: 52,
      background: { mode: "gradient", color: "#0b132b", gradientEnd: "#13294b", gradientAngle: 135, opacity: 0.86 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#38bdf899",
      borderRadius: 18,
      shadow: { enabled: true, x: 0, y: 8, blur: 20, color: "#00000088" },
      pattern: "glass",
      textAlign: "left",
    },
    namebox: {
      xOffset: 76,
      yOffset: -18,
      xalign: 0,
      paddingX: 24,
      paddingY: 8,
      background: { mode: "gradient", color: "#0284c7", gradientEnd: "#0369a1", gradientAngle: 90, opacity: 0.96 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#7dd3fc",
      borderRadius: 12,
      shadow: { enabled: true, x: 0, y: 4, blur: 10, color: "#00000066" },
      color: "#ffffff",
      pattern: "glass",
    },
    choice: {
      width: 780,
      spacing: 16,
      paddingX: 34,
      paddingY: 12,
      textAlign: "center",
      idle: {
        background: { mode: "solid", color: "#0f172a", gradientEnd: "#1e293b", gradientAngle: 90, opacity: 0.86 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#38bdf866",
        borderRadius: 12,
        textColor: "#e2e8f0",
        shadow: { enabled: true, x: 0, y: 3, blur: 10, color: "#00000066" },
        pattern: "glass",
      },
      hover: {
        background: { mode: "gradient", color: "#0284c7", gradientEnd: "#2563eb", gradientAngle: 90, opacity: 0.94 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#bae6fd",
        borderRadius: 12,
        textColor: "#ffffff",
        shadow: { enabled: true, x: 0, y: 0, blur: 14, color: "#38bdf899" },
        pattern: "glass",
      },
    },
    quickMenu: {
      fontSize: 15,
      idleColor: "#cbd5e1",
      hoverColor: "#7dd3fc",
      selectedColor: "#38bdf8",
      idleBg: "#0f172a99",
      hoverBg: "#0284c7cc",
      borderRadius: 8,
    },
    overlays: {
      mainMenu: { mode: "gradient", color: "#071022", gradientEnd: "#071022", gradientAngle: 90, opacity: 0.72 },
      gameMenu: { mode: "solid", color: "#071022", gradientEnd: "#0f172a", gradientAngle: 180, opacity: 0.8 },
      confirmColor: "#020617b3",
      navigationXpos: 48,
      navigationSpacing: 8,
    },
    frame: {
      background: { mode: "gradient", color: "#0f172a", gradientEnd: "#172554", gradientAngle: 160, opacity: 0.94 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#38bdf8aa",
      borderRadius: 16,
      padding: 28,
      shadow: { enabled: true, x: 0, y: 10, blur: 24, color: "#00000099" },
      pattern: "glass",
    },
    notify: {
      background: { mode: "solid", color: "#0f172a", gradientEnd: "#1e293b", gradientAngle: 90, opacity: 0.92 },
      borderWidth: 2,
      borderColor: "#38bdf8",
      borderRadius: 10,
      textColor: "#f8fafc",
    },
    slotOverrides: {},
  },
  {
    version: 1,
    name: "벚꽃 파스텔",
    presetId: "sakura-pastel",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#ec4899",
      hover: "#f472b6",
      idle: "#9d6a82",
      idleSmall: "#7c4f63",
      selected: "#be185d",
      insensitive: "#b89aa888",
      muted: "#fce7f3",
      hoverMuted: "#fbcfe8",
      text: "#4a2535",
      interfaceText: "#5a2b3f",
      mainMenuText: "#9d174d",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 23,
      nameSize: 27,
      interfaceSize: 23,
      labelSize: 28,
      notifySize: 17,
      titleSize: 54,
      lineHeight: 1.4,
      textShadow: { ...NO_SHADOW },
    },
    textbox: {
      height: 192,
      yalign: 1,
      marginX: 56,
      marginBottom: 16,
      paddingTop: 50,
      paddingRight: 58,
      paddingBottom: 24,
      paddingLeft: 58,
      background: { mode: "gradient", color: "#fff7fb", gradientEnd: "#ffe4f1", gradientAngle: 180, opacity: 0.93 },
      borderWidth: 3,
      borderStyle: "solid",
      borderColor: "#f472b6",
      borderRadius: 24,
      shadow: { enabled: true, x: 0, y: 6, blur: 16, color: "#9d174d33" },
      pattern: "dots",
      textAlign: "left",
    },
    namebox: {
      xOffset: 84,
      yOffset: -18,
      xalign: 0,
      paddingX: 28,
      paddingY: 8,
      background: { mode: "gradient", color: "#ec4899", gradientEnd: "#f472b6", gradientAngle: 90, opacity: 0.97 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#fff1f6",
      borderRadius: 20,
      shadow: { enabled: true, x: 0, y: 4, blur: 8, color: "#be185d44" },
      color: "#ffffff",
      pattern: "none",
    },
    choice: {
      width: 760,
      spacing: 14,
      paddingX: 38,
      paddingY: 12,
      textAlign: "center",
      idle: {
        background: { mode: "solid", color: "#fff8fc", gradientEnd: "#ffe4f1", gradientAngle: 90, opacity: 0.94 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#f9a8d4",
        borderRadius: 24,
        textColor: "#831843",
        shadow: { enabled: true, x: 0, y: 3, blur: 8, color: "#be185d22" },
        pattern: "none",
      },
      hover: {
        background: { mode: "gradient", color: "#f472b6", gradientEnd: "#fb7185", gradientAngle: 90, opacity: 0.98 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#ffffff",
        borderRadius: 24,
        textColor: "#ffffff",
        shadow: { enabled: true, x: 0, y: 4, blur: 12, color: "#ec489966" },
        pattern: "glass",
      },
    },
    quickMenu: {
      fontSize: 15,
      idleColor: "#831843",
      hoverColor: "#db2777",
      selectedColor: "#be185d",
      idleBg: "#fff1f7cc",
      hoverBg: "#fbcfe8ee",
      borderRadius: 12,
    },
    overlays: {
      mainMenu: { mode: "gradient", color: "#fff1f7", gradientEnd: "#ffe4f1", gradientAngle: 90, opacity: 0.72 },
      gameMenu: { mode: "solid", color: "#fff5f9", gradientEnd: "#fce7f3", gradientAngle: 180, opacity: 0.84 },
      confirmColor: "#50072466",
      navigationXpos: 52,
      navigationSpacing: 8,
    },
    frame: {
      background: { mode: "gradient", color: "#fff8fc", gradientEnd: "#ffe4f1", gradientAngle: 180, opacity: 0.97 },
      borderWidth: 3,
      borderStyle: "solid",
      borderColor: "#f472b6",
      borderRadius: 22,
      padding: 28,
      shadow: { enabled: true, x: 0, y: 8, blur: 18, color: "#9d174d33" },
      pattern: "dots",
    },
    notify: {
      background: { mode: "solid", color: "#fff1f7", gradientEnd: "#fce7f3", gradientAngle: 90, opacity: 0.95 },
      borderWidth: 2,
      borderColor: "#ec4899",
      borderRadius: 16,
      textColor: "#831843",
    },
    slotOverrides: {},
  },
  {
    version: 1,
    name: "클래식 비주얼 노벨",
    presetId: "classic-vn",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#f5b841",
      hover: "#ffd97d",
      idle: "#a3a3a3",
      idleSmall: "#cccccc",
      selected: "#ffffff",
      insensitive: "#66666680",
      muted: "#3b2c12",
      hoverMuted: "#5c451b",
      text: "#ffffff",
      interfaceText: "#f5f5f5",
      mainMenuText: "#ffd97d",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 23,
      nameSize: 30,
      interfaceSize: 24,
      labelSize: 28,
      notifySize: 17,
      titleSize: 52,
      lineHeight: 1.35,
      textShadow: { enabled: true, x: 1, y: 2, blur: 2, color: "#000000dd" },
    },
    textbox: {
      height: 188,
      yalign: 1,
      marginX: 0,
      marginBottom: 0,
      paddingTop: 48,
      paddingRight: 200,
      paddingBottom: 26,
      paddingLeft: 200,
      background: { mode: "gradient", color: "#0e1116", gradientEnd: "#07090d", gradientAngle: 180, opacity: 0.88 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#f5b841aa",
      borderRadius: 0,
      shadow: { ...NO_SHADOW },
      pattern: "double-line",
      textAlign: "left",
    },
    namebox: {
      xOffset: 196,
      yOffset: -20,
      xalign: 0,
      paddingX: 22,
      paddingY: 6,
      background: { mode: "solid", color: "#141820", gradientEnd: "#141820", gradientAngle: 90, opacity: 0.94 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#f5b841",
      borderRadius: 2,
      shadow: { ...NO_SHADOW },
      color: "#ffd97d",
      pattern: "none",
    },
    choice: {
      width: 790,
      spacing: 20,
      paddingX: 48,
      paddingY: 10,
      textAlign: "center",
      idle: {
        background: { mode: "solid", color: "#0f1218", gradientEnd: "#0f1218", gradientAngle: 90, opacity: 0.82 },
        borderWidth: 1,
        borderStyle: "solid",
        borderColor: "#f5b84177",
        borderRadius: 2,
        textColor: "#e5e5e5",
        shadow: { ...NO_SHADOW },
        pattern: "none",
      },
      hover: {
        background: { mode: "gradient", color: "#3d2d11", gradientEnd: "#1d170b", gradientAngle: 90, opacity: 0.95 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#ffd97d",
        borderRadius: 2,
        textColor: "#ffffff",
        shadow: { ...NO_SHADOW },
        pattern: "none",
      },
    },
    quickMenu: {
      fontSize: 14,
      idleColor: "#d4d4d4",
      hoverColor: "#ffd97d",
      selectedColor: "#f5b841",
      idleBg: "#00000000",
      hoverBg: "#f5b84133",
      borderRadius: 2,
    },
    overlays: {
      mainMenu: { mode: "solid", color: "#090b10", gradientEnd: "#090b10", gradientAngle: 90, opacity: 0.68 },
      gameMenu: { mode: "solid", color: "#090b10", gradientEnd: "#090b10", gradientAngle: 90, opacity: 0.78 },
      confirmColor: "#000000a6",
      navigationXpos: 40,
      navigationSpacing: 6,
    },
    frame: {
      background: { mode: "solid", color: "#11151d", gradientEnd: "#11151d", gradientAngle: 180, opacity: 0.94 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#f5b841aa",
      borderRadius: 4,
      padding: 28,
      shadow: { enabled: true, x: 0, y: 6, blur: 16, color: "#00000088" },
      pattern: "double-line",
    },
    notify: {
      background: { mode: "solid", color: "#11151d", gradientEnd: "#11151d", gradientAngle: 90, opacity: 0.92 },
      borderWidth: 1,
      borderColor: "#f5b841",
      borderRadius: 2,
      textColor: "#ffd97d",
    },
    slotOverrides: {},
  },
  {
    version: 1,
    name: "사이버 네온 HUD",
    presetId: "cyberpunk-hud",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#00f0ff",
      hover: "#ff2a85",
      idle: "#7f9bb8",
      idleSmall: "#a3c0dd",
      selected: "#00f0ff",
      insensitive: "#4b556380",
      muted: "#072836",
      hoverMuted: "#3b0a24",
      text: "#e6faff",
      interfaceText: "#d9f6ff",
      mainMenuText: "#00f0ff",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 22,
      nameSize: 27,
      interfaceSize: 23,
      labelSize: 26,
      notifySize: 16,
      titleSize: 54,
      lineHeight: 1.32,
      textShadow: { enabled: true, x: 0, y: 0, blur: 6, color: "#00f0ff88" },
    },
    textbox: {
      height: 192,
      yalign: 1,
      marginX: 36,
      marginBottom: 14,
      paddingTop: 46,
      paddingRight: 52,
      paddingBottom: 24,
      paddingLeft: 52,
      background: { mode: "gradient", color: "#05070f", gradientEnd: "#120726", gradientAngle: 120, opacity: 0.91 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#00f0ff",
      borderRadius: 4,
      shadow: { enabled: true, x: 0, y: 0, blur: 18, color: "#00f0ff55" },
      pattern: "scanlines",
      textAlign: "left",
    },
    namebox: {
      xOffset: 56,
      yOffset: -18,
      xalign: 0,
      paddingX: 24,
      paddingY: 7,
      background: { mode: "gradient", color: "#ff2a85", gradientEnd: "#7c3aed", gradientAngle: 90, opacity: 0.95 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#00f0ff",
      borderRadius: 2,
      shadow: { enabled: true, x: 0, y: 0, blur: 12, color: "#ff2a8577" },
      color: "#ffffff",
      pattern: "corner-frame",
    },
    choice: {
      width: 780,
      spacing: 14,
      paddingX: 34,
      paddingY: 11,
      textAlign: "left",
      idle: {
        background: { mode: "solid", color: "#080c1a", gradientEnd: "#130b24", gradientAngle: 90, opacity: 0.9 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#00f0ff88",
        borderRadius: 2,
        textColor: "#d9f6ff",
        shadow: { enabled: true, x: 0, y: 0, blur: 8, color: "#00f0ff33" },
        pattern: "corner-frame",
      },
      hover: {
        background: { mode: "gradient", color: "#ff2a85", gradientEnd: "#0891b2", gradientAngle: 90, opacity: 0.96 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#ffffff",
        borderRadius: 2,
        textColor: "#ffffff",
        shadow: { enabled: true, x: 0, y: 0, blur: 14, color: "#ff2a8599" },
        pattern: "scanlines",
      },
    },
    quickMenu: {
      fontSize: 13,
      idleColor: "#7dd3fc",
      hoverColor: "#ff2a85",
      selectedColor: "#00f0ff",
      idleBg: "#05070fcc",
      hoverBg: "#1e1b4bee",
      borderRadius: 2,
    },
    overlays: {
      mainMenu: { mode: "gradient", color: "#050712", gradientEnd: "#140829", gradientAngle: 135, opacity: 0.78 },
      gameMenu: { mode: "solid", color: "#050712", gradientEnd: "#140829", gradientAngle: 180, opacity: 0.85 },
      confirmColor: "#03030bcc",
      navigationXpos: 44,
      navigationSpacing: 8,
    },
    frame: {
      background: { mode: "gradient", color: "#070b18", gradientEnd: "#160a2a", gradientAngle: 150, opacity: 0.95 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#00f0ff",
      borderRadius: 4,
      padding: 26,
      shadow: { enabled: true, x: 0, y: 0, blur: 18, color: "#00f0ff44" },
      pattern: "corner-frame",
    },
    notify: {
      background: { mode: "solid", color: "#070b18", gradientEnd: "#160a2a", gradientAngle: 90, opacity: 0.95 },
      borderWidth: 2,
      borderColor: "#ff2a85",
      borderRadius: 2,
      textColor: "#00f0ff",
    },
    slotOverrides: {},
  },
  {
    version: 1,
    name: "양피지 판타지",
    presetId: "parchment-fantasy",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#9a3412",
      hover: "#b45309",
      idle: "#785a3d",
      idleSmall: "#664a2e",
      selected: "#7c2d12",
      insensitive: "#a18a7288",
      muted: "#e6d5b8",
      hoverMuted: "#d8c099",
      text: "#3a2614",
      interfaceText: "#3a2614",
      mainMenuText: "#7c2d12",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 23,
      nameSize: 28,
      interfaceSize: 23,
      labelSize: 28,
      notifySize: 17,
      titleSize: 54,
      lineHeight: 1.42,
      textShadow: { ...NO_SHADOW },
    },
    textbox: {
      height: 196,
      yalign: 1,
      marginX: 52,
      marginBottom: 16,
      paddingTop: 50,
      paddingRight: 58,
      paddingBottom: 26,
      paddingLeft: 58,
      background: { mode: "gradient", color: "#f6ebd4", gradientEnd: "#e9d4ae", gradientAngle: 180, opacity: 0.96 },
      borderWidth: 4,
      borderStyle: "double",
      borderColor: "#784922",
      borderRadius: 10,
      shadow: { enabled: true, x: 0, y: 6, blur: 16, color: "#2b190855" },
      pattern: "double-line",
      textAlign: "left",
    },
    namebox: {
      xOffset: 78,
      yOffset: -20,
      xalign: 0,
      paddingX: 26,
      paddingY: 7,
      background: { mode: "gradient", color: "#784922", gradientEnd: "#5c3415", gradientAngle: 180, opacity: 0.98 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#e6c382",
      borderRadius: 6,
      shadow: { enabled: true, x: 0, y: 3, blur: 8, color: "#2b190855" },
      color: "#fdf3dc",
      pattern: "none",
    },
    choice: {
      width: 760,
      spacing: 14,
      paddingX: 38,
      paddingY: 11,
      textAlign: "center",
      idle: {
        background: { mode: "gradient", color: "#f6ebd4", gradientEnd: "#e9d4ae", gradientAngle: 180, opacity: 0.95 },
        borderWidth: 3,
        borderStyle: "double",
        borderColor: "#8a5a2b",
        borderRadius: 8,
        textColor: "#3a2614",
        shadow: { enabled: true, x: 0, y: 3, blur: 8, color: "#2b190833" },
        pattern: "none",
      },
      hover: {
        background: { mode: "gradient", color: "#9a3412", gradientEnd: "#7c2d12", gradientAngle: 180, opacity: 0.98 },
        borderWidth: 3,
        borderStyle: "double",
        borderColor: "#f3d59b",
        borderRadius: 8,
        textColor: "#fff7ed",
        shadow: { enabled: true, x: 0, y: 4, blur: 10, color: "#2b190855" },
        pattern: "none",
      },
    },
    quickMenu: {
      fontSize: 14,
      idleColor: "#5c3415",
      hoverColor: "#9a3412",
      selectedColor: "#7c2d12",
      idleBg: "#f6ebd4cc",
      hoverBg: "#e2c799ee",
      borderRadius: 6,
    },
    overlays: {
      mainMenu: { mode: "gradient", color: "#efe0c2", gradientEnd: "#dec497", gradientAngle: 90, opacity: 0.74 },
      gameMenu: { mode: "solid", color: "#efe0c2", gradientEnd: "#e3cca4", gradientAngle: 180, opacity: 0.85 },
      confirmColor: "#24140688",
      navigationXpos: 52,
      navigationSpacing: 8,
    },
    frame: {
      background: { mode: "gradient", color: "#f6ebd4", gradientEnd: "#e9d4ae", gradientAngle: 180, opacity: 0.98 },
      borderWidth: 4,
      borderStyle: "double",
      borderColor: "#784922",
      borderRadius: 10,
      padding: 28,
      shadow: { enabled: true, x: 0, y: 8, blur: 18, color: "#2b190855" },
      pattern: "double-line",
    },
    notify: {
      background: { mode: "solid", color: "#f6ebd4", gradientEnd: "#e9d4ae", gradientAngle: 90, opacity: 0.96 },
      borderWidth: 2,
      borderColor: "#784922",
      borderRadius: 6,
      textColor: "#3a2614",
    },
    slotOverrides: {},
  },
  {
    version: 1,
    name: "레트로 RPG 윈도우",
    presetId: "retro-rpg",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#ffe66d",
      hover: "#fff3b0",
      idle: "#cbd5e1",
      idleSmall: "#e2e8f0",
      selected: "#ffe66d",
      insensitive: "#94a3b888",
      muted: "#0b2478",
      hoverMuted: "#193bb0",
      text: "#ffffff",
      interfaceText: "#ffffff",
      mainMenuText: "#ffe66d",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 24,
      nameSize: 26,
      interfaceSize: 24,
      labelSize: 28,
      notifySize: 18,
      titleSize: 50,
      lineHeight: 1.35,
      textShadow: { enabled: true, x: 2, y: 2, blur: 0, color: "#000000ff" },
    },
    textbox: {
      height: 192,
      yalign: 1,
      marginX: 32,
      marginBottom: 14,
      paddingTop: 44,
      paddingRight: 44,
      paddingBottom: 24,
      paddingLeft: 44,
      background: { mode: "gradient", color: "#1542b8", gradientEnd: "#040842", gradientAngle: 180, opacity: 0.96 },
      borderWidth: 4,
      borderStyle: "double",
      borderColor: "#ffffff",
      borderRadius: 6,
      shadow: { enabled: true, x: 0, y: 4, blur: 0, color: "#00000099" },
      pattern: "double-line",
      textAlign: "left",
    },
    namebox: {
      xOffset: 54,
      yOffset: -18,
      xalign: 0,
      paddingX: 20,
      paddingY: 6,
      background: { mode: "gradient", color: "#1542b8", gradientEnd: "#07105c", gradientAngle: 180, opacity: 0.98 },
      borderWidth: 3,
      borderStyle: "solid",
      borderColor: "#ffffff",
      borderRadius: 4,
      shadow: { enabled: true, x: 2, y: 2, blur: 0, color: "#000000aa" },
      color: "#ffe66d",
      pattern: "none",
    },
    choice: {
      width: 740,
      spacing: 12,
      paddingX: 30,
      paddingY: 11,
      textAlign: "left",
      idle: {
        background: { mode: "gradient", color: "#1542b8", gradientEnd: "#07105c", gradientAngle: 180, opacity: 0.95 },
        borderWidth: 3,
        borderStyle: "double",
        borderColor: "#e2e8f0",
        borderRadius: 4,
        textColor: "#ffffff",
        shadow: { enabled: true, x: 2, y: 2, blur: 0, color: "#00000088" },
        pattern: "none",
      },
      hover: {
        background: { mode: "gradient", color: "#2563eb", gradientEnd: "#1e3a8a", gradientAngle: 180, opacity: 0.98 },
        borderWidth: 3,
        borderStyle: "double",
        borderColor: "#ffe66d",
        borderRadius: 4,
        textColor: "#ffe66d",
        shadow: { enabled: true, x: 2, y: 2, blur: 0, color: "#000000aa" },
        pattern: "none",
      },
    },
    quickMenu: {
      fontSize: 14,
      idleColor: "#e2e8f0",
      hoverColor: "#ffe66d",
      selectedColor: "#ffe66d",
      idleBg: "#07105ccc",
      hoverBg: "#1d4ed8ee",
      borderRadius: 2,
    },
    overlays: {
      mainMenu: { mode: "gradient", color: "#06104f", gradientEnd: "#020526", gradientAngle: 180, opacity: 0.78 },
      gameMenu: { mode: "gradient", color: "#06104f", gradientEnd: "#020526", gradientAngle: 180, opacity: 0.88 },
      confirmColor: "#00000099",
      navigationXpos: 44,
      navigationSpacing: 8,
    },
    frame: {
      background: { mode: "gradient", color: "#1542b8", gradientEnd: "#040842", gradientAngle: 180, opacity: 0.98 },
      borderWidth: 4,
      borderStyle: "double",
      borderColor: "#ffffff",
      borderRadius: 6,
      padding: 26,
      shadow: { enabled: true, x: 4, y: 4, blur: 0, color: "#000000aa" },
      pattern: "double-line",
    },
    notify: {
      background: { mode: "solid", color: "#07105c", gradientEnd: "#040842", gradientAngle: 180, opacity: 0.96 },
      borderWidth: 3,
      borderColor: "#ffffff",
      borderRadius: 4,
      textColor: "#ffe66d",
    },
    slotOverrides: {},
  },
  {
    version: 1,
    name: "미니멀 잉크",
    presetId: "minimal-ink",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#111827",
      hover: "#374151",
      idle: "#6b7280",
      idleSmall: "#9ca3af",
      selected: "#111827",
      insensitive: "#9ca3af80",
      muted: "#e5e7eb",
      hoverMuted: "#d1d5db",
      text: "#111827",
      interfaceText: "#1f2937",
      mainMenuText: "#111827",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 22,
      nameSize: 26,
      interfaceSize: 22,
      labelSize: 26,
      notifySize: 16,
      titleSize: 52,
      lineHeight: 1.45,
      textShadow: { ...NO_SHADOW },
    },
    textbox: {
      height: 184,
      yalign: 1,
      marginX: 72,
      marginBottom: 20,
      paddingTop: 46,
      paddingRight: 48,
      paddingBottom: 24,
      paddingLeft: 48,
      background: { mode: "solid", color: "#ffffff", gradientEnd: "#f9fafb", gradientAngle: 180, opacity: 0.94 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#111827",
      borderRadius: 2,
      shadow: { enabled: true, x: 6, y: 6, blur: 0, color: "#11182733" },
      pattern: "none",
      textAlign: "left",
    },
    namebox: {
      xOffset: 72,
      yOffset: -18,
      xalign: 0,
      paddingX: 20,
      paddingY: 6,
      background: { mode: "solid", color: "#111827", gradientEnd: "#111827", gradientAngle: 90, opacity: 1 },
      borderWidth: 0,
      borderStyle: "none",
      borderColor: "#111827",
      borderRadius: 0,
      shadow: { ...NO_SHADOW },
      color: "#ffffff",
      pattern: "none",
    },
    choice: {
      width: 740,
      spacing: 12,
      paddingX: 30,
      paddingY: 12,
      textAlign: "left",
      idle: {
        background: { mode: "solid", color: "#ffffff", gradientEnd: "#ffffff", gradientAngle: 90, opacity: 0.95 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#111827",
        borderRadius: 0,
        textColor: "#111827",
        shadow: { enabled: true, x: 4, y: 4, blur: 0, color: "#11182722" },
        pattern: "none",
      },
      hover: {
        background: { mode: "solid", color: "#111827", gradientEnd: "#111827", gradientAngle: 90, opacity: 0.98 },
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "#111827",
        borderRadius: 0,
        textColor: "#ffffff",
        shadow: { enabled: true, x: 4, y: 4, blur: 0, color: "#11182744" },
        pattern: "none",
      },
    },
    quickMenu: {
      fontSize: 13,
      idleColor: "#4b5563",
      hoverColor: "#111827",
      selectedColor: "#111827",
      idleBg: "#ffffffcc",
      hoverBg: "#e5e7ebee",
      borderRadius: 0,
    },
    overlays: {
      mainMenu: { mode: "solid", color: "#f9fafb", gradientEnd: "#f9fafb", gradientAngle: 90, opacity: 0.8 },
      gameMenu: { mode: "solid", color: "#f9fafb", gradientEnd: "#f9fafb", gradientAngle: 90, opacity: 0.88 },
      confirmColor: "#11182766",
      navigationXpos: 52,
      navigationSpacing: 8,
    },
    frame: {
      background: { mode: "solid", color: "#ffffff", gradientEnd: "#ffffff", gradientAngle: 180, opacity: 0.98 },
      borderWidth: 2,
      borderStyle: "solid",
      borderColor: "#111827",
      borderRadius: 2,
      padding: 28,
      shadow: { enabled: true, x: 8, y: 8, blur: 0, color: "#1118272b" },
      pattern: "none",
    },
    notify: {
      background: { mode: "solid", color: "#111827", gradientEnd: "#111827", gradientAngle: 90, opacity: 0.96 },
      borderWidth: 0,
      borderColor: "#111827",
      borderRadius: 0,
      textColor: "#ffffff",
    },
    slotOverrides: {},
  },
  {
    version: 1,
    name: "Ren'Py 기본 스킨",
    presetId: "renpy-default",
    resolution: { width: 1280, height: 720 },
    palette: {
      accent: "#0099cc",
      hover: "#66c1e0",
      idle: "#888888",
      idleSmall: "#aaaaaa",
      selected: "#ffffff",
      insensitive: "#8888887f",
      muted: "#003d51",
      hoverMuted: "#005b7a",
      text: "#ffffff",
      interfaceText: "#ffffff",
      mainMenuText: "#ffffff",
    },
    typography: {
      textFont: "DejaVuSans.ttf",
      nameFont: "DejaVuSans.ttf",
      interfaceFont: "DejaVuSans.ttf",
      textSize: 22,
      nameSize: 30,
      interfaceSize: 24,
      labelSize: 28,
      notifySize: 16,
      titleSize: 50,
      lineHeight: 1.3,
      textShadow: { ...NO_SHADOW },
    },
    textbox: {
      height: 185,
      yalign: 1,
      marginX: 0,
      marginBottom: 0,
      paddingTop: 50,
      paddingRight: 268,
      paddingBottom: 22,
      paddingLeft: 268,
      background: { mode: "gradient", color: "#000000", gradientEnd: "#000000", gradientAngle: 180, opacity: 0.78 },
      borderWidth: 0,
      borderStyle: "none",
      borderColor: "#0099cc",
      borderRadius: 0,
      shadow: { ...NO_SHADOW },
      pattern: "none",
      textAlign: "left",
    },
    namebox: {
      xOffset: 240,
      yOffset: 0,
      xalign: 0,
      paddingX: 16,
      paddingY: 5,
      background: { mode: "solid", color: "#000000", gradientEnd: "#000000", gradientAngle: 90, opacity: 0 },
      borderWidth: 0,
      borderStyle: "none",
      borderColor: "#0099cc",
      borderRadius: 0,
      shadow: { ...NO_SHADOW },
      color: "#0099cc",
      pattern: "none",
    },
    choice: {
      width: 790,
      spacing: 22,
      paddingX: 100,
      paddingY: 6,
      textAlign: "center",
      idle: {
        background: { mode: "solid", color: "#000000", gradientEnd: "#000000", gradientAngle: 90, opacity: 0.75 },
        borderWidth: 0,
        borderStyle: "none",
        borderColor: "#0099cc",
        borderRadius: 0,
        textColor: "#cccccc",
        shadow: { ...NO_SHADOW },
        pattern: "none",
      },
      hover: {
        background: { mode: "solid", color: "#003d51", gradientEnd: "#005b7a", gradientAngle: 90, opacity: 0.9 },
        borderWidth: 1,
        borderStyle: "solid",
        borderColor: "#0099cc",
        borderRadius: 0,
        textColor: "#ffffff",
        shadow: { ...NO_SHADOW },
        pattern: "none",
      },
    },
    quickMenu: {
      fontSize: 14,
      idleColor: "#aaaaaa",
      hoverColor: "#66c1e0",
      selectedColor: "#0099cc",
      idleBg: "#00000000",
      hoverBg: "#003d5166",
      borderRadius: 2,
    },
    overlays: {
      mainMenu: { mode: "solid", color: "#000000", gradientEnd: "#000000", gradientAngle: 90, opacity: 0.55 },
      gameMenu: { mode: "solid", color: "#000000", gradientEnd: "#000000", gradientAngle: 90, opacity: 0.7 },
      confirmColor: "#00000080",
      navigationXpos: 40,
      navigationSpacing: 4,
    },
    frame: {
      background: { mode: "solid", color: "#0c1017", gradientEnd: "#0c1017", gradientAngle: 180, opacity: 0.92 },
      borderWidth: 1,
      borderStyle: "solid",
      borderColor: "#0099cc80",
      borderRadius: 2,
      padding: 24,
      shadow: { ...NO_SHADOW },
      pattern: "none",
    },
    notify: {
      background: { mode: "solid", color: "#000000", gradientEnd: "#000000", gradientAngle: 90, opacity: 0.85 },
      borderWidth: 0,
      borderColor: "#0099cc",
      borderRadius: 0,
      textColor: "#ffffff",
    },
    slotOverrides: {},
  },
];

export const LEGACY_GUI_PRESETS = originalPresets.filter(p => p.presetId !== "renpy-default");

function storyPreset(pattern: "letter" | "tide" | "charcoal"): GuiThemeSpec {
  const s = cloneGuiSpec(originalPresets[0]);
  const paper = pattern === "letter";
  const sea = pattern === "tide";
  const ink = pattern === "charcoal";
  const [name, base, edge, text, accent, dark] = {
    letter: ["방과 후 우편함", "#fff8eb", "#f6c4c2", "#482036", "#992448", "#52152e"],
    tide: ["유리 파도", "#093949", "#116266", "#f3fffb", "#8cf3d6", "#042733"],
    charcoal: ["여백의 숲", "#090909", "#252525", "#fffdf7", "#e7e1d3", "#101010"],
  }[pattern];
  s.name = name;
  s.presetId = pattern;
  const focus = paper ? "#ffd094" : accent;
  const inverse = paper ? base : dark;
  Object.assign(s.palette, {
    accent: focus, hover: paper ? "#fff2cd" : "#ffffff", idle: paper ? "#ffe7eb" : text,
    idleSmall: paper ? "#ffe7eb" : text, selected: "#ffffff", insensitive: "#aaa7a480",
    muted: dark, hoverMuted: edge, text, interfaceText: paper ? base : text, mainMenuText: focus,
  });
  const surface = (fill: string, end: string, line: string, radius: number) => ({
    background: {mode: "gradient" as const, color: fill, gradientEnd: end, gradientAngle: sea ? 115 : 180,
      opacity: paper ? 0.98 : ink ? 0.89 : 0.93},
    borderColor: line, borderWidth: ink ? 0 : paper ? 3 : 2,
    borderStyle: ink ? "none" as const : "solid" as const, borderRadius: radius,
    shadow: {enabled: !ink, x: paper ? 4 : 0, y: paper ? 5 : 6, blur: paper ? 0 : 12,
      color: paper ? "#9e395975" : "#02253166"}, pattern,
  });
  const radius = paper ? 6 : sea ? 32 : 0;
  s.typography.textShadow.enabled = false;
  Object.assign(s.textbox, surface(base, edge, accent, radius), {
    height: ink ? 168 : 188, marginX: ink ? 0 : sea ? 72 : 44, marginBottom: ink ? 0 : 24,
    paddingLeft: ink ? 116 : 62, paddingRight: ink ? 116 : 62, paddingTop: 54,
    textAlign: ink ? "center" : "left",
  });
  Object.assign(s.namebox, surface(ink ? dark : accent, ink ? dark : accent, inverse, sea ? 24 : 2),
    {color: ink ? text : inverse, xOffset: ink ? 116 : sea ? 110 : 84, yOffset: -14, paddingX: 30});
  s.choice.width = paper ? 650 : sea ? 760 : 920;
  s.choice.spacing = ink ? 6 : 18;
  s.choice.idle = {...surface(base, edge, accent, radius), textColor: text};
  s.choice.hover = {...surface(accent, accent, inverse, radius), textColor: inverse};
  Object.assign(s.frame, surface(dark, dark, focus, radius));
  Object.assign(s.notify, {background: {...s.frame.background}, borderRadius: radius, borderColor: focus, textColor: focus});
  Object.assign(s.quickMenu, {idleColor: "#ffffff", hoverColor: inverse, selectedColor: focus,
    idleBg: dark + "dd", hoverBg: accent, borderRadius: sea ? 16 : 0});
  for (const bg of [s.overlays.mainMenu, s.overlays.gameMenu]) {
    Object.assign(bg, {color: dark, gradientEnd: paper ? "#802345" : base, opacity: 0.96});
  }
  s.overlays.navigationXpos = paper ? 84 : sea ? 64 : 36;
  s.overlays.navigationSpacing = ink ? 18 : 12;
  return s;
}

export const BUILTIN_GUI_PRESETS = [
  originalPresets.find(p => p.presetId === "renpy-default")!,
  storyPreset("letter"), storyPreset("tide"), storyPreset("charcoal"),
];

export function getGuiPreset(id: string): GuiThemeSpec {
  return cloneGuiSpec([...BUILTIN_GUI_PRESETS, ...LEGACY_GUI_PRESETS].find(p => p.presetId === id) ?? BUILTIN_GUI_PRESETS[0]);
}

/**
 * 시안을 다른 해상도로 옮깁니다. 치수는 화면 배율로 한 번만 환산하고, 높이와 배율이 같으면 그대로 둡니다.
 * 사용자 이미지의 분할선은 이미지 자체의 픽셀 기준이므로 환산하지 않습니다.
 */
export function scaleGuiSpec(spec: GuiThemeSpec, resolution: GuiThemeSpec["resolution"]): GuiThemeSpec {
  const next = cloneGuiSpec(spec);
  next.resolution = { ...resolution };
  const ratio = guiScale(resolution) / guiScale(spec.resolution);
  const down = resolution.height / spec.resolution.height;
  if (!Number.isFinite(ratio) || ratio <= 0 || (ratio === 1 && down === 1)) return next;
  const px = (v: number) => Math.round(v * ratio);
  const line = (v: number) => (v > 0 ? Math.max(1, px(v)) : 0);
  const shadow = (sh: GuiShadowSpec) => {
    sh.x = px(sh.x);
    sh.y = px(sh.y);
    sh.blur = px(sh.blur);
  };
  const t = next.typography;
  for (const k of ["textSize", "nameSize", "interfaceSize", "labelSize", "notifySize", "titleSize"] as const) t[k] = px(t[k]);
  for (const k of ["height", "marginX", "marginBottom", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const) {
    next.textbox[k] = px(next.textbox[k]);
  }
  for (const k of ["xOffset", "yOffset", "paddingX", "paddingY"] as const) next.namebox[k] = px(next.namebox[k]);
  for (const k of ["spacing", "paddingX", "paddingY"] as const) next.choice[k] = px(next.choice[k]);
  next.choice.width = Math.min(resolution.width, px(next.choice.width));
  next.frame.padding = px(next.frame.padding);
  next.quickMenu.fontSize = px(next.quickMenu.fontSize);
  next.quickMenu.borderRadius = px(next.quickMenu.borderRadius);
  next.overlays.navigationXpos = px(next.overlays.navigationXpos);
  next.overlays.navigationSpacing = px(next.overlays.navigationSpacing);
  for (const box of [next.textbox, next.namebox, next.choice.idle, next.choice.hover, next.frame, next.notify]) {
    box.borderWidth = line(box.borderWidth);
    box.borderRadius = px(box.borderRadius);
  }
  for (const sh of [t.textShadow, next.textbox.shadow, next.namebox.shadow, next.choice.idle.shadow, next.choice.hover.shadow, next.frame.shadow]) {
    shadow(sh);
  }
  // 직접 정한 화면 좌표: 화면 비율이 달라도 같은 상대 위치에 둡니다.
  const across = resolution.width / spec.resolution.width;
  if (next.choice.x !== undefined) next.choice.x = Math.round(next.choice.x * across);
  if (next.choice.y !== undefined) next.choice.y = Math.round(next.choice.y * down);
  if (next.notify.x !== undefined) next.notify.x = Math.round(next.notify.x * across);
  next.notify.y = Math.round((next.notify.y ?? 45) * down);
  for (const ov of Object.values(next.slotOverrides)) {
    if (ov?.borders && ov.mode !== "image") ov.borders = ov.borders.map(px) as [number, number, number, number];
  }
  return next;
}

export function switchGuiPreset(current: GuiThemeSpec, id: string): GuiThemeSpec {
  const next = scaleGuiSpec(getGuiPreset(id), current.resolution);
  next.slotOverrides = JSON.parse(JSON.stringify(current.slotOverrides)) as GuiThemeSpec["slotOverrides"];
  const {textFont, nameFont, interfaceFont} = current.typography;
  Object.assign(next.typography, {textFont, nameFont, interfaceFont});
  return next;
}


// ---------------------------------------------------------------------------
// Color & WCAG Contrast Utilities
// ---------------------------------------------------------------------------

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED_COLORS = new Map(
  (
    "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 " +
    "black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 " +
    "chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff " +
    "darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 " +
    "darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 " +
    "darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f " +
    "darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 " +
    "dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc " +
    "ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 " +
    "honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa " +
    "lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff " +
    "lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 " +
    "lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 " +
    "lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 " +
    "mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 " +
    "mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 " +
    "midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 " +
    "oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa " +
    "palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f " +
    "pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f " +
    "royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee " +
    "sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa " +
    "springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 " +
    "violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32 transparent:00000000"
  )
    .split(" ")
    .map((pair) => pair.split(":") as [string, string]),
);

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** hex, CSS 색 이름, rgb()/rgba()를 해석합니다. 해석할 수 없으면 null. */
function tryParseColor(raw: string): RgbaColor | null {
  let s = raw.trim().toLowerCase();
  const named = NAMED_COLORS.get(s);
  if (named) s = `#${named}`;
  if (HEX_COLOR_RE.test(s)) {
    const h = s.length <= 5 ? s.slice(1).replace(/./g, "$&$&") : s.slice(1);
    const at = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: at(0), g: at(2), b: at(4), a: h.length === 8 ? at(6) / 255 : 1 };
  }
  const fn = s.match(/^rgba?\(([^()]*)\)$/);
  if (!fn) return null;
  const parts = fn[1].trim().split(/\s*[,/]\s*|\s+/);
  if (parts.length < 3 || parts.length > 4) return null;
  const nums = parts.map((p, i) => {
    const m = p.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(%?)$/);
    if (!m) return NaN;
    const max = i === 3 ? 1 : 255;
    return Math.max(0, Math.min(max, m[2] ? (Number(m[1]) / 100) * max : Number(m[1])));
  });
  if (nums.some(Number.isNaN)) return null;
  return { r: Math.round(nums[0]), g: Math.round(nums[1]), b: Math.round(nums[2]), a: nums[3] ?? 1 };
}

export function parseCssColorToRgba(raw: string | undefined, fallback: RgbaColor = { r: 15, g: 23, b: 42, a: 1 }): RgbaColor {
  return (raw && tryParseColor(raw)) || { ...fallback };
}

/** Ren'Py가 읽을 수 있는 hex 색으로 바꿉니다. 이미 hex면 그대로 두고, 해석할 수 없으면 null. */
export function normalizeCssColor(raw: string): string | null {
  const s = raw.trim();
  if (HEX_COLOR_RE.test(s)) return s;
  const c = tryParseColor(s);
  if (!c) return null;
  return c.a >= 1 ? rgbaToHex6(c) : `${rgbaToHex6(c)}${hex2(c.a * 255)}`;
}

function hex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
}

export function rgbaToHex6(c: RgbaColor | string): string {
  const rgba = typeof c === "string" ? parseCssColorToRgba(c) : c;
  return `#${hex2(rgba.r)}${hex2(rgba.g)}${hex2(rgba.b)}`;
}

export function rgbaToCss(c: RgbaColor): string {
  const a = Math.round(Math.max(0, Math.min(1, c.a)) * 100) / 100;
  if (a >= 1) return rgbaToHex6(c);
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;
}

export function hexWithOpacityToRgba(hex: string, opacity: number): string {
  const c = parseCssColorToRgba(hex);
  return rgbaToCss({ ...c, a: Math.max(0, Math.min(1, opacity)) });
}

export function backgroundToCss(bg: GuiBackgroundSpec): string {
  const c1 = hexWithOpacityToRgba(bg.color, bg.opacity);
  if (bg.mode === "gradient") {
    const c2 = hexWithOpacityToRgba(bg.gradientEnd, bg.opacity);
    return `linear-gradient(${Math.round(bg.gradientAngle)}deg, ${c1}, ${c2})`;
  }
  return c1;
}

export function backgroundBaseColor(bg: GuiBackgroundSpec): string {
  if (bg.mode === "solid") return rgbaToHex6(bg.color);
  const a = parseCssColorToRgba(bg.color);
  const b = parseCssColorToRgba(bg.gradientEnd);
  return rgbaToHex6({ r: (a.r + b.r) / 2, g: (a.g + b.g) / 2, b: (a.b + b.b) / 2, a: 1 });
}

function relativeLuminance(c: RgbaColor): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

export function computeContrastRatio(
  fgRaw: string,
  bgInput: string | GuiBackgroundSpec,
): { ratio: number; grade: "AAA" | "AA" | "주의" } {
  const fg = parseCssColorToRgba(fgRaw, { r: 255, g: 255, b: 255, a: 1 });
  const bgHex = typeof bgInput === "string" ? bgInput : backgroundBaseColor(bgInput);
  const bg = parseCssColorToRgba(bgHex, { r: 15, g: 23, b: 42, a: 1 });
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  const rounded = Math.round(ratio * 100) / 100;
  const grade = rounded >= 7 ? "AAA" : rounded >= 4.5 ? "AA" : "주의";
  return { ratio: rounded, grade };
}

export function computeNineSliceBorders(
  radius: number,
  borderWidth: number,
  padX = 8,
  padY = 8,
): [number, number, number, number] {
  const minCorner = Math.ceil(Math.max(0, radius) + Math.max(0, borderWidth) + 2);
  const h = Math.max(4, Math.min(180, Math.max(Math.round(padX), minCorner)));
  const v = Math.max(4, Math.min(180, Math.max(Math.round(padY), minCorner)));
  return [h, v, h, v];
}

// ---------------------------------------------------------------------------
// Bidirectional CSS Serializer & Parser
// ---------------------------------------------------------------------------

function formatShadowCss(sh: GuiShadowSpec): string {
  if (!sh.enabled) return "none";
  return `${Math.round(sh.x)}px ${Math.round(sh.y)}px ${Math.round(sh.blur)}px ${sh.color}`;
}

function formatBorderCss(width: number, style: GuiBorderStyle, color: string): string {
  if (width <= 0 || style === "none") return "none";
  return `${Math.round(width)}px ${style} ${color}`;
}

export function serializeGuiCss(spec: GuiThemeSpec): string {
  const lines = [
    `/* Ren'Py Studio GUI Design CSS — ${spec.name} (${spec.resolution.width}x${spec.resolution.height}) */`,
    `:root {`,
    `  --gui-accent: ${spec.palette.accent};`,
    `  --gui-hover: ${spec.palette.hover};`,
    `  --gui-idle: ${spec.palette.idle};`,
    `  --gui-idle-small: ${spec.palette.idleSmall};`,
    `  --gui-selected: ${spec.palette.selected};`,
    `  --gui-muted: ${spec.palette.muted};`,
    `  --gui-text: ${spec.palette.text};`,
    `  --gui-interface-text: ${spec.palette.interfaceText};`,
    `  --gui-main-menu-text: ${spec.palette.mainMenuText};`,
    `}`,
    ``,
    `.textbox {`,
    `  height: ${Math.round(spec.textbox.height)}px;`,
    `  margin-inline: ${Math.round(spec.textbox.marginX)}px;`,
    `  margin-bottom: ${Math.round(spec.textbox.marginBottom)}px;`,
    `  padding: ${Math.round(spec.textbox.paddingTop)}px ${Math.round(spec.textbox.paddingRight)}px ${Math.round(spec.textbox.paddingBottom)}px ${Math.round(spec.textbox.paddingLeft)}px;`,
    `  background: ${backgroundToCss(spec.textbox.background)};`,
    `  border: ${formatBorderCss(spec.textbox.borderWidth, spec.textbox.borderStyle, spec.textbox.borderColor)};`,
    `  border-radius: ${Math.round(spec.textbox.borderRadius)}px;`,
    `  box-shadow: ${formatShadowCss(spec.textbox.shadow)};`,
    `  text-align: ${spec.textbox.textAlign};`,
    `  --renpy-pattern: ${spec.textbox.pattern};`,
    `}`,
    ``,
    `.namebox {`,
    `  left: ${Math.round(spec.namebox.xOffset)}px;`,
    `  top: ${Math.round(spec.namebox.yOffset)}px;`,
    `  padding: ${Math.round(spec.namebox.paddingY)}px ${Math.round(spec.namebox.paddingX)}px;`,
    `  background: ${backgroundToCss(spec.namebox.background)};`,
    `  border: ${formatBorderCss(spec.namebox.borderWidth, spec.namebox.borderStyle, spec.namebox.borderColor)};`,
    `  border-radius: ${Math.round(spec.namebox.borderRadius)}px;`,
    `  box-shadow: ${formatShadowCss(spec.namebox.shadow)};`,
    `  color: ${spec.namebox.color};`,
    `  font-size: ${Math.round(spec.typography.nameSize)}px;`,
    `  --renpy-pattern: ${spec.namebox.pattern};`,
    `}`,
    ``,
    `.dialogue {`,
    `  color: var(--gui-text);`,
    `  font-size: ${Math.round(spec.typography.textSize)}px;`,
    `  line-height: ${spec.typography.lineHeight};`,
    `  text-align: ${spec.textbox.textAlign};`,
    `  text-shadow: ${formatShadowCss(spec.typography.textShadow)};`,
    `}`,
    ``,
    `.choice-button {`,
    `  width: ${Math.round(spec.choice.width)}px;`,
    `  gap: ${Math.round(spec.choice.spacing)}px;`,
    `  padding: ${Math.round(spec.choice.paddingY)}px ${Math.round(spec.choice.paddingX)}px;`,
    `  text-align: ${spec.choice.textAlign};`,
    `  background: ${backgroundToCss(spec.choice.idle.background)};`,
    `  border: ${formatBorderCss(spec.choice.idle.borderWidth, spec.choice.idle.borderStyle, spec.choice.idle.borderColor)};`,
    `  border-radius: ${Math.round(spec.choice.idle.borderRadius)}px;`,
    `  box-shadow: ${formatShadowCss(spec.choice.idle.shadow)};`,
    `  color: ${spec.choice.idle.textColor};`,
    `  --renpy-pattern: ${spec.choice.idle.pattern};`,
    `}`,
    ``,
    `.choice-button:hover {`,
    `  background: ${backgroundToCss(spec.choice.hover.background)};`,
    `  border: ${formatBorderCss(spec.choice.hover.borderWidth, spec.choice.hover.borderStyle, spec.choice.hover.borderColor)};`,
    `  border-radius: ${Math.round(spec.choice.hover.borderRadius)}px;`,
    `  box-shadow: ${formatShadowCss(spec.choice.hover.shadow)};`,
    `  color: ${spec.choice.hover.textColor};`,
    `  --renpy-pattern: ${spec.choice.hover.pattern};`,
    `}`,
    ``,
    `.quick-menu {`,
    `  font-size: ${Math.round(spec.quickMenu.fontSize)}px;`,
    `  color: ${spec.quickMenu.idleColor};`,
    `  background: ${spec.quickMenu.idleBg};`,
    `  border-radius: ${Math.round(spec.quickMenu.borderRadius)}px;`,
    `}`,
    ``,
    `.quick-menu:hover {`,
    `  color: ${spec.quickMenu.hoverColor};`,
    `  background: ${spec.quickMenu.hoverBg};`,
    `}`,
    ``,
    `.quick-menu.is-selected {`,
    `  color: ${spec.quickMenu.selectedColor};`,
    `}`,
    ``,
    `.main-menu-overlay {`,
    `  background: ${backgroundToCss(spec.overlays.mainMenu)};`,
    `  left: ${Math.round(spec.overlays.navigationXpos)}px;`,
    `  gap: ${Math.round(spec.overlays.navigationSpacing)}px;`,
    `  color: var(--gui-main-menu-text);`,
    `}`,
    ``,
    `.game-menu-overlay {`,
    `  background: ${backgroundToCss(spec.overlays.gameMenu)};`,
    `}`,
    ``,
    `.frame {`,
    `  padding: ${Math.round(spec.frame.padding)}px;`,
    `  background: ${backgroundToCss(spec.frame.background)};`,
    `  border: ${formatBorderCss(spec.frame.borderWidth, spec.frame.borderStyle, spec.frame.borderColor)};`,
    `  border-radius: ${Math.round(spec.frame.borderRadius)}px;`,
    `  box-shadow: ${formatShadowCss(spec.frame.shadow)};`,
    `  --renpy-pattern: ${spec.frame.pattern};`,
    `}`,
    ``,
    `.notify {`,
    `  background: ${backgroundToCss(spec.notify.background)};`,
    `  border: ${Math.round(spec.notify.borderWidth)}px solid ${spec.notify.borderColor};`,
    `  border-radius: ${Math.round(spec.notify.borderRadius)}px;`,
    `  color: ${spec.notify.textColor};`,
    `  font-size: ${Math.round(spec.typography.notifySize)}px;`,
    `}`,
    ``,
  ];
  return lines.join("\n");
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function parsePx(raw: string | undefined): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(-?\d+(?:\.\d+)?)(?:px)?$/i);
  if (!m) return null;
  return Number(m[1]);
}

function splitTopLevelSpaces(input: string): string[] {
  return input.match(/(?:[^\s()]|\((?:[^()]|\([^()]*\))*\))+/g) ?? [];
}

// 해석할 수 없는 값은 모두 null을 돌려주고, 호출한 쪽에서 이전 값을 유지하며 진단을 남깁니다.
function parseBackgroundValue(raw: string, prev: GuiBackgroundSpec): GuiBackgroundSpec | null {
  const val = raw.trim();
  // 같은 색이면 원래 표기를 유지해 왕복에서 값이 달라지지 않게 합니다.
  const keep = (c: RgbaColor, old: string) => (rgbaToHex6(c) === rgbaToHex6(old) ? old : rgbaToHex6(c));
  const gradMatch = val.match(/^linear-gradient\(([\s\S]+)\)$/i);
  if (gradMatch) {
    const args = splitTopLevelCommas(gradMatch[1]);
    let angle = prev.gradientAngle;
    let colorIdx = 0;
    if (args[0] && /deg$/i.test(args[0])) {
      const parsed = Number(args[0].replace(/deg$/i, ""));
      angle = Number.isFinite(parsed) ? parsed : 180;
      if (angle === Math.round(prev.gradientAngle)) angle = prev.gradientAngle;
      colorIdx = 1;
    } else if (args[0] && args[0].startsWith("to ")) {
      const dir = args[0].toLowerCase();
      if (dir.includes("right")) angle = 90;
      else if (dir.includes("left")) angle = 270;
      else if (dir.includes("top")) angle = 0;
      else angle = 180;
      colorIdx = 1;
    }
    const c1Raw = (args[colorIdx] ?? "").replace(/\s+\d+(?:\.\d+)?%$/, "").trim();
    const c2Raw = (args[colorIdx + 1] ?? c1Raw).replace(/\s+\d+(?:\.\d+)?%$/, "").trim();
    const c1 = tryParseColor(c1Raw);
    const c2 = tryParseColor(c2Raw);
    if (!c1 || !c2) return null;
    return {
      mode: "gradient",
      color: keep(c1, prev.color),
      gradientEnd: keep(c2, prev.gradientEnd),
      gradientAngle: angle,
      opacity: Math.round(((c1.a + c2.a) / 2) * 100) / 100,
    };
  }
  const c = tryParseColor(val);
  if (!c) return null;
  const color = keep(c, prev.color);
  return {
    mode: "solid",
    color,
    gradientEnd: color === prev.color ? prev.gradientEnd : color,
    gradientAngle: prev.gradientAngle,
    opacity: Math.round(c.a * 100) / 100,
  };
}

interface BorderValue {
  borderWidth: number;
  borderStyle: GuiBorderStyle;
  borderColor: string;
}

function parseBorderShorthand(raw: string, prev: BorderValue): BorderValue | null {
  const tokens = splitTopLevelSpaces(raw);
  if (tokens.length === 1 && (tokens[0].toLowerCase() === "none" || parsePx(tokens[0]) === 0)) {
    // 이미 보이지 않는 테두리면 두께·종류까지 그대로 두고, 색은 항상 유지합니다 (패턴 선 색으로도 쓰임).
    if (prev.borderWidth <= 0 || prev.borderStyle === "none") return prev;
    return { borderWidth: 0, borderStyle: "none", borderColor: prev.borderColor };
  }
  let width: number | null = null;
  let style: GuiBorderStyle | null = null;
  let color: string | null = null;
  for (const token of tokens) {
    const px = parsePx(token);
    const lower = token.toLowerCase();
    if (px !== null && px >= 0 && width === null) width = px;
    else if (BORDER_STYLE_OPTIONS.some((o) => o.id === lower) && style === null) style = lower as GuiBorderStyle;
    else if (color === null && normalizeCssColor(token)) color = normalizeCssColor(token);
    else return null;
  }
  if (width === null || style === null) return null;
  if (width === Math.round(prev.borderWidth)) width = prev.borderWidth;
  return { borderWidth: width, borderStyle: style, borderColor: color ?? prev.borderColor };
}

function parseShadowValue(raw: string, prev: GuiShadowSpec, warn: (message: string) => void): GuiShadowSpec {
  if (raw.trim().toLowerCase() === "none") return { ...prev, enabled: false };
  const layers = splitTopLevelCommas(raw);
  const lengths: number[] = [];
  let color: string | null = null;
  for (const token of splitTopLevelSpaces(layers[0] ?? "")) {
    const px = parsePx(token);
    if (token.toLowerCase() === "inset") {
      warn("안쪽 그림자(inset)는 지원하지 않아 이전 그림자를 유지합니다.");
      return prev;
    }
    if (px !== null) lengths.push(px);
    else if (color === null && normalizeCssColor(token)) color = normalizeCssColor(token);
    else lengths.push(NaN);
  }
  if (lengths.length < 2 || lengths.length > 4 || lengths.some(Number.isNaN)) {
    warn(`해석할 수 없는 그림자 값이라 이전 값을 유지합니다: ${raw}`);
    return prev;
  }
  if (layers.length > 1) warn("그림자는 하나만 지원합니다. 첫 번째 그림자만 적용합니다.");
  if (lengths[3]) warn("그림자 확산(spread) 값은 지원하지 않아 무시합니다.");
  const same = (n: number, old: number) => (n === Math.round(old) ? old : n);
  return {
    enabled: true,
    x: same(lengths[0], prev.x),
    y: same(lengths[1], prev.y),
    blur: same(Math.max(0, lengths[2] ?? 0), prev.blur),
    color: color ?? prev.color,
  };
}

function parsePatternValue(raw: string): GuiPatternKind | null {
  const p = raw.trim().toLowerCase();
  if (PATTERN_OPTIONS.some(option => option.id === p)) {
    return p as GuiPatternKind;
  }
  return null;
}

const UNSUPPORTED_PROPS: Record<string, string> = {
  "backdrop-filter": "정적 9-Slice PNG에서는 실시간 블러(backdrop-filter)를 재현할 수 없어 투명도·글래스 광택 패턴으로 대체하세요.",
  animation: "CSS 키프레임 애니메이션은 Ren'Py PNG 스킨으로 변환되지 않습니다 (Ren'Py transform 권장).",
  transition: "CSS transition은 Ren'Py의 hover 이미지 전환으로 자동 처리됩니다.",
  filter: "CSS filter 효과는 PNG 생성 시 무시됩니다.",
  transform: "CSS transform은 Ren'Py 위치 속성(xpos/ypos) 또는 screen에서 제어하세요.",
};

export function parseGuiCss(
  cssText: string,
  baseSpec: GuiThemeSpec,
): { spec: GuiThemeSpec; diagnostics: CssDiagnostic[] } {
  const spec = cloneGuiSpec(baseSpec);
  const diagnostics: CssDiagnostic[] = [];

  // Strip block comments while keeping line count intact for accurate diagnostic line numbers.
  const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

  const openCount = (stripped.match(/\{/g) ?? []).length;
  const closeCount = (stripped.match(/\}/g) ?? []).length;
  if (openCount !== closeCount) {
    diagnostics.push({
      severity: "warning",
      line: 1,
      message: `중괄호 개수가 일치하지 않습니다 ('{' ${openCount}개, '}' ${closeCount}개).`,
    });
  }

  const vars: Record<string, string> = {
    "--gui-accent": spec.palette.accent,
    "--gui-hover": spec.palette.hover,
    "--gui-idle": spec.palette.idle,
    "--gui-idle-small": spec.palette.idleSmall,
    "--gui-selected": spec.palette.selected,
    "--gui-muted": spec.palette.muted,
    "--gui-text": spec.palette.text,
    "--gui-interface-text": spec.palette.interfaceText,
    "--gui-main-menu-text": spec.palette.mainMenuText,
  };

  interface Rule {
    selector: string;
    decls: { prop: string; value: string; line: number }[];
  }
  const rules: Rule[] = [];
  const blockRe = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(stripped)) !== null) {
    const selector = match[1].trim().replace(/\s+/g, " ");
    const body = match[2];
    const bodyOffset = match.index + match[1].length + 1;
    const baseLine = stripped.slice(0, bodyOffset).split("\n").length;
    const decls: { prop: string; value: string; line: number }[] = [];

    let offset = 0;
    for (const rawDecl of body.split(";")) {
      const colonIdx = rawDecl.indexOf(":");
      const lineNum = baseLine + body.slice(0, offset).split("\n").length - 1;
      offset += rawDecl.length + 1;
      if (colonIdx <= 0) continue;
      const prop = rawDecl.slice(0, colonIdx).trim().toLowerCase();
      const value = rawDecl.slice(colonIdx + 1).replace(/\s*!\s*important\s*$/i, "").trim();
      if (!prop || !value) continue;
      if (prop.startsWith("--gui-")) {
        vars[prop] = value;
      }
      decls.push({ prop, value, line: lineNum });
    }
    rules.push({ selector, decls });
  }

  const resolveVars = (val: string) =>
    val.replace(/var\(\s*(--[a-z0-9-_]+)\s*(?:,\s*([^)]+))?\)/gi, (_, name: string, fb?: string) => {
      return vars[name.toLowerCase()] ?? fb?.trim() ?? _;
    });

  // 글자 크기 등의 상한은 720p 기준이므로 큰 해상도에서는 함께 늘립니다.
  const limitScale = Math.max(1, spec.resolution.height / BASE_HEIGHT);
  let line = 1;
  let property = "";
  const warn = (message: string) => {
    diagnostics.push({ severity: "warning", line, property, message });
  };
  const color = (val: string, prev: string): string => {
    const next = normalizeCssColor(val);
    if (!next) warn(`해석할 수 없는 색이라 이전 값을 유지합니다: ${val}`);
    return next ?? prev;
  };
  // serializeGuiCss는 정수로 반올림하므로, 같은 값이면 원래 값을 제한 없이 유지합니다.
  const size = (val: string, prev: number, min = -Infinity, max = Infinity): number => {
    const n = parsePx(val);
    if (n === null || n === Math.round(prev)) return prev;
    return Math.max(min, Math.min(max * limitScale, n));
  };
  const background = (val: string, prev: GuiBackgroundSpec): GuiBackgroundSpec => {
    const next = parseBackgroundValue(val, prev);
    if (!next) warn(`해석할 수 없는 배경이라 이전 값을 유지합니다: ${val}`);
    return next ?? prev;
  };
  const border = (val: string, prev: BorderValue): BorderValue => {
    const next = parseBorderShorthand(val, prev);
    if (!next) warn(`해석할 수 없는 테두리라 이전 값을 유지합니다: ${val}`);
    const { borderWidth, borderStyle, borderColor } = next ?? prev;
    return { borderWidth, borderStyle, borderColor };
  };
  const shadow = (val: string, prev: GuiShadowSpec) => parseShadowValue(val, prev, warn);

  // Pass 1: apply :root variables to palette
  for (const rule of rules) {
    if (rule.selector !== ":root") continue;
    for (const decl of rule.decls) {
      const prop = decl.prop;
      const v = resolveVars(decl.value);
      line = decl.line;
      property = prop;
      if (prop === "--gui-accent") spec.palette.accent = color(v, spec.palette.accent);
      else if (prop === "--gui-hover") spec.palette.hover = color(v, spec.palette.hover);
      else if (prop === "--gui-idle") spec.palette.idle = color(v, spec.palette.idle);
      else if (prop === "--gui-idle-small") spec.palette.idleSmall = color(v, spec.palette.idleSmall);
      else if (prop === "--gui-selected") spec.palette.selected = color(v, spec.palette.selected);
      else if (prop === "--gui-muted") spec.palette.muted = color(v, spec.palette.muted);
      else if (prop === "--gui-text") spec.palette.text = color(v, spec.palette.text);
      else if (prop === "--gui-interface-text") spec.palette.interfaceText = color(v, spec.palette.interfaceText);
      else if (prop === "--gui-main-menu-text") spec.palette.mainMenuText = color(v, spec.palette.mainMenuText);
    }
  }

  // Pass 2: apply selector rules
  for (const rule of rules) {
    if (rule.selector === ":root") continue;
    for (const decl of rule.decls) {
      const prop = decl.prop;
      const val = resolveVars(decl.value);
      line = decl.line;
      property = prop;

      if (UNSUPPORTED_PROPS[prop]) {
        diagnostics.push({ severity: "info", line, property: prop, message: UNSUPPORTED_PROPS[prop] });
        continue;
      }

      const sel = rule.selector;
      if (sel === ".textbox") {
        if (prop === "height") spec.textbox.height = size(val, spec.textbox.height, 80, 600);
        else if (prop === "margin-inline") spec.textbox.marginX = size(val, spec.textbox.marginX, 0, 400);
        else if (prop === "margin-bottom") spec.textbox.marginBottom = size(val, spec.textbox.marginBottom, 0, 240);
        else if (prop === "padding") {
          const p = val.split(/\s+/);
          const box = spec.textbox;
          box.paddingTop = size(p[0], box.paddingTop);
          box.paddingRight = size(p[1] ?? p[0], box.paddingRight);
          box.paddingBottom = size(p[2] ?? p[0], box.paddingBottom);
          box.paddingLeft = size(p[3] ?? p[1] ?? p[0], box.paddingLeft);
        }
        else if (prop === "background" || prop === "background-color") spec.textbox.background = background(val, spec.textbox.background);
        else if (prop === "border") Object.assign(spec.textbox, border(val, spec.textbox));
        else if (prop === "border-width") spec.textbox.borderWidth = size(val, spec.textbox.borderWidth, 0, 24);
        else if (prop === "border-style" && ["solid", "dashed", "double", "none"].includes(val)) spec.textbox.borderStyle = val as GuiBorderStyle;
        else if (prop === "border-color") spec.textbox.borderColor = color(val, spec.textbox.borderColor);
        else if (prop === "border-radius") spec.textbox.borderRadius = size(val, spec.textbox.borderRadius, 0, 80);
        else if (prop === "box-shadow") spec.textbox.shadow = shadow(val, spec.textbox.shadow);
        else if (prop === "text-align" && ["left", "center", "right"].includes(val)) spec.textbox.textAlign = val as "left" | "center" | "right";
        else if (prop === "--renpy-pattern") { const pt = parsePatternValue(val); if (pt) spec.textbox.pattern = pt; }
      } else if (sel === ".namebox") {
        if (prop === "left") spec.namebox.xOffset = size(val, spec.namebox.xOffset);
        else if (prop === "top") spec.namebox.yOffset = size(val, spec.namebox.yOffset);
        else if (prop === "padding") {
          const p = val.split(/\s+/);
          spec.namebox.paddingY = size(p[0], spec.namebox.paddingY);
          spec.namebox.paddingX = size(p[1] ?? p[0], spec.namebox.paddingX);
        }
        else if (prop === "background" || prop === "background-color") spec.namebox.background = background(val, spec.namebox.background);
        else if (prop === "border") Object.assign(spec.namebox, border(val, spec.namebox));
        else if (prop === "border-width") spec.namebox.borderWidth = size(val, spec.namebox.borderWidth, 0, 16);
        else if (prop === "border-style" && ["solid", "dashed", "double", "none"].includes(val)) spec.namebox.borderStyle = val as GuiBorderStyle;
        else if (prop === "border-color") spec.namebox.borderColor = color(val, spec.namebox.borderColor);
        else if (prop === "border-radius") spec.namebox.borderRadius = size(val, spec.namebox.borderRadius, 0, 48);
        else if (prop === "box-shadow") spec.namebox.shadow = shadow(val, spec.namebox.shadow);
        else if (prop === "color") spec.namebox.color = color(val, spec.namebox.color);
        else if (prop === "font-size") spec.typography.nameSize = size(val, spec.typography.nameSize, 12, 64);
        else if (prop === "--renpy-pattern") { const pt = parsePatternValue(val); if (pt) spec.namebox.pattern = pt; }
      } else if (sel === ".dialogue") {
        if (prop === "color") spec.palette.text = color(val, spec.palette.text);
        else if (prop === "font-size") spec.typography.textSize = size(val, spec.typography.textSize, 12, 56);
        else if (prop === "line-height") { const n = Number(val); if (!Number.isNaN(n) && n >= 0.9 && n <= 3) spec.typography.lineHeight = n; }
        else if (prop === "text-align" && ["left", "center", "right"].includes(val)) spec.textbox.textAlign = val as "left" | "center" | "right";
        else if (prop === "text-shadow") spec.typography.textShadow = shadow(val, spec.typography.textShadow);
      } else if (sel === ".choice-button") {
        if (prop === "width") spec.choice.width = size(val, spec.choice.width, 240, 1800);
        else if (prop === "gap") spec.choice.spacing = size(val, spec.choice.spacing, 0, 80);
        else if (prop === "padding") {
          const p = val.split(/\s+/);
          spec.choice.paddingY = size(p[0], spec.choice.paddingY);
          spec.choice.paddingX = size(p[1] ?? p[0], spec.choice.paddingX);
        }
        else if (prop === "text-align" && ["left", "center", "right"].includes(val)) spec.choice.textAlign = val as "left" | "center" | "right";
        else if (prop === "background" || prop === "background-color") spec.choice.idle.background = background(val, spec.choice.idle.background);
        else if (prop === "border") Object.assign(spec.choice.idle, border(val, spec.choice.idle));
        else if (prop === "border-radius") spec.choice.idle.borderRadius = size(val, spec.choice.idle.borderRadius, 0, 60);
        else if (prop === "box-shadow") spec.choice.idle.shadow = shadow(val, spec.choice.idle.shadow);
        else if (prop === "color") spec.choice.idle.textColor = color(val, spec.choice.idle.textColor);
        else if (prop === "--renpy-pattern") { const pt = parsePatternValue(val); if (pt) spec.choice.idle.pattern = pt; }
      } else if (sel === ".choice-button:hover") {
        if (prop === "background" || prop === "background-color") spec.choice.hover.background = background(val, spec.choice.hover.background);
        else if (prop === "border") Object.assign(spec.choice.hover, border(val, spec.choice.hover));
        else if (prop === "border-radius") spec.choice.hover.borderRadius = size(val, spec.choice.hover.borderRadius, 0, 60);
        else if (prop === "box-shadow") spec.choice.hover.shadow = shadow(val, spec.choice.hover.shadow);
        else if (prop === "color") spec.choice.hover.textColor = color(val, spec.choice.hover.textColor);
        else if (prop === "--renpy-pattern") { const pt = parsePatternValue(val); if (pt) spec.choice.hover.pattern = pt; }
      } else if (sel === ".quick-menu") {
        if (prop === "font-size") spec.quickMenu.fontSize = size(val, spec.quickMenu.fontSize, 10, 36);
        else if (prop === "color") spec.quickMenu.idleColor = color(val, spec.quickMenu.idleColor);
        else if (prop === "background" || prop === "background-color") spec.quickMenu.idleBg = color(val, spec.quickMenu.idleBg);
        else if (prop === "border-radius") spec.quickMenu.borderRadius = size(val, spec.quickMenu.borderRadius, 0, 24);
      } else if (sel === ".quick-menu:hover") {
        if (prop === "color") spec.quickMenu.hoverColor = color(val, spec.quickMenu.hoverColor);
        else if (prop === "background" || prop === "background-color") spec.quickMenu.hoverBg = color(val, spec.quickMenu.hoverBg);
      } else if (sel === ".quick-menu.is-selected") {
        if (prop === "color") spec.quickMenu.selectedColor = color(val, spec.quickMenu.selectedColor);
      } else if (sel === ".main-menu-overlay") {
        if (prop === "background" || prop === "background-color") spec.overlays.mainMenu = background(val, spec.overlays.mainMenu);
        else if (prop === "left") spec.overlays.navigationXpos = size(val, spec.overlays.navigationXpos, 0, 800);
        else if (prop === "gap") spec.overlays.navigationSpacing = size(val, spec.overlays.navigationSpacing, 0, 60);
        else if (prop === "color") spec.palette.mainMenuText = color(val, spec.palette.mainMenuText);
      } else if (sel === ".game-menu-overlay") {
        if (prop === "background" || prop === "background-color") spec.overlays.gameMenu = background(val, spec.overlays.gameMenu);
      } else if (sel === ".frame") {
        if (prop === "padding") spec.frame.padding = size(val, spec.frame.padding, 0, 120);
        else if (prop === "background" || prop === "background-color") spec.frame.background = background(val, spec.frame.background);
        else if (prop === "border") Object.assign(spec.frame, border(val, spec.frame));
        else if (prop === "border-radius") spec.frame.borderRadius = size(val, spec.frame.borderRadius, 0, 60);
        else if (prop === "box-shadow") spec.frame.shadow = shadow(val, spec.frame.shadow);
        else if (prop === "--renpy-pattern") { const pt = parsePatternValue(val); if (pt) spec.frame.pattern = pt; }
      } else if (sel === ".notify") {
        if (prop === "background" || prop === "background-color") spec.notify.background = background(val, spec.notify.background);
        else if (prop === "border") {
          const b = border(val, { ...spec.notify, borderStyle: "solid" });
          spec.notify.borderWidth = b.borderStyle === "none" ? 0 : b.borderWidth;
          spec.notify.borderColor = b.borderColor;
        }
        else if (prop === "border-radius") spec.notify.borderRadius = size(val, spec.notify.borderRadius, 0, 40);
        else if (prop === "color") spec.notify.textColor = color(val, spec.notify.textColor);
        else if (prop === "font-size") spec.typography.notifySize = size(val, spec.typography.notifySize, 10, 40);
      }
    }
  }

  return { spec, diagnostics };
}

// ---------------------------------------------------------------------------
// gui.rpy Hydrator & Ren'Py Compiler
// ---------------------------------------------------------------------------

const PY_ESCAPES: Record<string, string> = { "\\": "\\", "'": "'", '"': '"', n: "\n", r: "\r", t: "\t" };

function unquoteStr(raw: string | null): string | null {
  const m = raw?.trim().match(/^(['"])((?:\\.|(?!\1)[^\\])*)\1$/);
  if (!m) return null;
  let known = true;
  const text = m[2].replace(/\\(.)/g, (_, ch: string) => {
    known &&= ch in PY_ESCAPES;
    return PY_ESCAPES[ch] ?? "";
  });
  return known ? text : null;
}

/** gui.rpy에 쓸 Python 문자열 리터럴 */
function pyString(value: string): string {
  const body = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  return `"${body}"`;
}

function parseBorders(raw: string | null | undefined): [number, number, number, number] | null {
  const m = raw?.match(/^Borders\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : null;
}

function extractNum(raw: string | null): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/^-?\d+(?:\.\d+)?$/);
  return m ? Number(m[0]) : null;
}

export function hydrateGuiSpecFromRpy(guiRpyContent: string, fallback?: GuiThemeSpec): GuiThemeSpec {
  let base = cloneGuiSpec(fallback ?? getGuiPreset("renpy-default"));
  delete base.sourceDefines;
  if (!guiRpyContent.trim()) return base;

  const initMatch = guiRpyContent.match(/gui\.init\(\s*(\d+)\s*,\s*(\d+)\s*\)/);
  if (initMatch) {
    const w = Number(initMatch[1]);
    const h = Number(initMatch[2]);
    // gui.rpy에 없는 값도 프로젝트 해상도에 맞는 크기로 채웁니다.
    if (w >= 320 && h >= 240) base = scaleGuiSpec(base, { width: w, height: h });
  }

  // `define gui.x = gui.y`처럼 다른 변수를 가리키면 그 값을 따라갑니다.
  const read = (key: string): string | null => {
    let raw = extractDefine(guiRpyContent, key);
    for (let depth = 0; depth < 8 && raw && /^gui\.\w+$/.test(raw); depth += 1) {
      raw = extractDefine(guiRpyContent, raw);
    }
    return raw;
  };
  const font = (k: string) => unquoteStr(read(k));
  const s = (k: string) => {
    const v = unquoteStr(read(k));
    return v !== null && HEX_COLOR_RE.test(v) ? v : null;
  };
  const n = (k: string) => extractNum(read(k));
  const align = (k: string): "left" | "center" | "right" | null =>
    ({ "0": "left", "0.5": "center", "1": "right" } as const)[String(n(k))] ?? null;

  base.palette.accent = s("gui.accent_color") ?? base.palette.accent;
  base.palette.hover = s("gui.hover_color") ?? base.palette.hover;
  base.palette.idle = s("gui.idle_color") ?? base.palette.idle;
  base.palette.idleSmall = s("gui.idle_small_color") ?? base.palette.idleSmall;
  base.palette.selected = s("gui.selected_color") ?? base.palette.selected;
  base.palette.insensitive = s("gui.insensitive_color") ?? base.palette.insensitive;
  base.palette.muted = s("gui.muted_color") ?? base.palette.muted;
  base.palette.hoverMuted = s("gui.hover_muted_color") ?? base.palette.hoverMuted;
  base.palette.text = s("gui.text_color") ?? base.palette.text;
  base.palette.interfaceText = s("gui.interface_text_color") ?? base.palette.interfaceText;
  base.palette.mainMenuText = s("gui.main_menu_text_color") ?? base.palette.mainMenuText;

  base.typography.textFont = font("gui.text_font") ?? base.typography.textFont;
  base.typography.nameFont = font("gui.name_text_font") ?? base.typography.nameFont;
  base.typography.interfaceFont = font("gui.interface_text_font") ?? base.typography.interfaceFont;
  base.typography.textSize = n("gui.text_size") ?? base.typography.textSize;
  base.typography.nameSize = n("gui.name_text_size") ?? base.typography.nameSize;
  base.typography.interfaceSize = n("gui.interface_text_size") ?? base.typography.interfaceSize;
  base.typography.labelSize = n("gui.label_text_size") ?? base.typography.labelSize;
  base.typography.notifySize = n("gui.notify_text_size") ?? base.typography.notifySize;
  base.typography.titleSize = n("gui.title_text_size") ?? base.typography.titleSize;

  const tbH = n("gui.textbox_height");
  if (tbH !== null && tbH - base.textbox.marginBottom >= 80) base.textbox.height = tbH - base.textbox.marginBottom;
  const dlgX = n("gui.dialogue_xpos");
  const dlgY = n("gui.dialogue_ypos");
  const dlgW = n("gui.dialogue_width");
  if (dlgX !== null && dlgX >= base.textbox.marginX) base.textbox.paddingLeft = dlgX - base.textbox.marginX;
  if (dlgY !== null && dlgY >= 0) base.textbox.paddingTop = dlgY;
  if (dlgX !== null && dlgW !== null && dlgW >= 200) {
    base.textbox.paddingRight = Math.max(0, base.resolution.width - base.textbox.marginX - dlgX - dlgW);
  }
  const nameX = n("gui.name_xpos");
  const nameY = n("gui.name_ypos");
  if (nameX !== null) base.namebox.xOffset = nameX;
  if (nameY !== null) base.namebox.yOffset = nameY;
  const nameAlign = n("gui.name_xalign");
  if (nameAlign === 0 || nameAlign === 0.5 || nameAlign === 1) base.namebox.xalign = nameAlign;
  base.textbox.textAlign = align("gui.dialogue_text_xalign") ?? base.textbox.textAlign;

  const cw = n("gui.choice_button_width");
  if (cw !== null && cw >= 200) base.choice.width = cw;
  const cs = n("gui.choice_spacing");
  if (cs !== null && cs >= 0) base.choice.spacing = cs;
  base.choice.textAlign = align("gui.choice_button_text_xalign") ?? base.choice.textAlign;
  base.choice.idle.textColor = s("gui.choice_button_text_idle_color") ?? base.choice.idle.textColor;
  base.choice.hover.textColor = s("gui.choice_button_text_hover_color") ?? base.choice.hover.textColor;

  base.quickMenu.fontSize = n("gui.quick_button_text_size") ?? base.quickMenu.fontSize;
  base.quickMenu.idleColor = s("gui.quick_button_text_idle_color") ?? base.quickMenu.idleColor;
  base.quickMenu.selectedColor = s("gui.quick_button_text_selected_color") ?? base.quickMenu.selectedColor;

  const yalign=n("gui.textbox_yalign")
  if(yalign!==null&&yalign>=0&&yalign<=1)base.textbox.yalign=yalign
  const notify=n("gui.notify_ypos")
  if(notify!==null)base.notify.y=notify
  const nx = n("gui.navigation_xpos");
  if (nx !== null && nx >= 0) base.overlays.navigationXpos = nx;
  const ns = n("gui.navigation_spacing");
  if (ns !== null && ns >= 0) base.overlays.navigationSpacing = ns;

  // 시안으로 표현할 수 없는 값(Borders 등)도 사용자가 바꾸기 전까지는 원래 값을 쓰도록 기억합니다.
  const source: Record<string, GuiSourceDefine> = {};
  for (const { key, rhs } of computeGuiDefines(base)) {
    const raw = extractDefine(guiRpyContent, key);
    if (raw) source[key] = { rhs: raw, auto: rhs };
  }
  base.sourceDefines = source;
  return base;
}

function bordersTuple(b: [number, number, number, number]): string {
  return `Borders(${Math.round(b[0])}, ${Math.round(b[1])}, ${Math.round(b[2])}, ${Math.round(b[3])})`;
}

/** 분할선을 gui.rpy 변수로 내보내는 슬롯 */
export const SLOT_BORDER_KEYS: Partial<Record<GuiSlotId, string>> = {
  namebox: "gui.namebox_borders",
  choice_idle: "gui.choice_button_borders",
  choice_hover: "gui.choice_button_borders",
  frame: "gui.frame_borders",
  notify: "gui.notify_frame_borders",
  slot_idle: "gui.slot_button_borders",
  slot_hover: "gui.slot_button_borders",
};

export function getEffectiveSlotBorders(spec: GuiThemeSpec, slotId: GuiSlotId): [number, number, number, number] {
  const override = spec.slotOverrides[slotId]?.borders;
  if (override && override.length === 4) {
    return [Math.round(override[0]), Math.round(override[1]), Math.round(override[2]), Math.round(override[3])];
  }
  const auto = computeAutoSlotBorders(spec, slotId);
  const key = SLOT_BORDER_KEYS[slotId];
  const source = key ? spec.sourceDefines?.[key] : undefined;
  return (source?.auto === bordersTuple(auto) && parseBorders(source.rhs)) || auto;
}

function computeAutoSlotBorders(spec: GuiThemeSpec, slotId: GuiSlotId): [number, number, number, number] {
  switch (slotId) {
    case "namebox":
      return computeNineSliceBorders(spec.namebox.borderRadius, spec.namebox.borderWidth, spec.namebox.paddingX, spec.namebox.paddingY);
    case "choice_idle":
    case "choice_hover":
      return computeNineSliceBorders(
        Math.max(spec.choice.idle.borderRadius, spec.choice.hover.borderRadius),
        Math.max(spec.choice.idle.borderWidth, spec.choice.hover.borderWidth),
        Math.min(guiPx(spec, 48), spec.choice.paddingX),
        Math.min(guiPx(spec, 20), spec.choice.paddingY),
      );
    case "frame":
      return computeNineSliceBorders(spec.frame.borderRadius, spec.frame.borderWidth, spec.frame.padding, spec.frame.padding);
    case "notify":
      return computeNineSliceBorders(spec.notify.borderRadius, spec.notify.borderWidth, guiPx(spec, 18), guiPx(spec, 6));
    case "slot_idle":
    case "slot_hover":
      return computeNineSliceBorders(spec.frame.borderRadius, spec.frame.borderWidth, guiPx(spec, 14), guiPx(spec, 14));
    default:
      return [0, 0, 0, 0];
  }
}

export function compileGuiDefines(spec: GuiThemeSpec): GuiDefineEntry[] {
  const computed = computeGuiDefines(spec);
  const source = spec.sourceDefines;
  if (!source) return computed;
  const changed = new Set(computed.filter(({ key, rhs }) => source[key]?.auto !== rhs).map(({ key }) => key));
  return computed.flatMap((entry) => {
    const raw = source[entry.key]?.rhs;
    // 바꾼 변수를 가리키는 식을 남기면 이 값까지 함께 바뀌므로 시안의 값을 직접 씁니다.
    if (!raw || changed.has(entry.key) || (raw.match(/gui\.\w+/g) ?? []).some((ref) => changed.has(ref))) return [entry];
    // 단순한 값이 아닌 식은 다시 쓰지 않고 파일에 있는 그대로 둡니다.
    if (!isPlainRhs(raw)) return [];
    // 데스크톱 백엔드는 여러 줄에 걸친 값을 받지 않습니다.
    return [{ key: entry.key, rhs: parseBorders(raw) ? raw.replace(/\s+/g, " ") : raw }];
  });
}

function isPlainRhs(raw: string): boolean {
  return /^(?:-?\d+(?:\.\d+)?|gui\.\w+|None)$/.test(raw) || unquoteStr(raw) !== null || parseBorders(raw) !== null;
}

/** 시안의 값만으로 만든 변수 목록 (gui.rpy에서 읽은 원래 식은 고려하지 않음) */
function computeGuiDefines(input: GuiThemeSpec): GuiDefineEntry[] {
  const spec: GuiThemeSpec = { ...input, sourceDefines: undefined };
  const fallback = BUILTIN_GUI_PRESETS[0];
  const color = (value: string, safe: string) => `'${normalizeCssColor(value) ?? safe}'`;
  const W = spec.resolution.width;
  const dlgX = Math.max(0, Math.round(spec.textbox.marginX + spec.textbox.paddingLeft));
  const dlgWidth = Math.max(200, Math.round(W - (spec.textbox.marginX * 2) - spec.textbox.paddingLeft - spec.textbox.paddingRight));
  const nameboxBorders = getEffectiveSlotBorders(spec, "namebox");
  const choiceBorders = getEffectiveSlotBorders(spec, "choice_idle");
  const frameBorders = getEffectiveSlotBorders(spec, "frame");
  const notifyBorders = getEffectiveSlotBorders(spec, "notify");
  const slotBorders = getEffectiveSlotBorders(spec, "slot_idle");
  const confirmMin = guiPx(spec, 24);
  const alignVal = (a: "left" | "center" | "right") => (a === "center" ? "0.5" : a === "right" ? "1.0" : "0.0");

  return [
    { key: "gui.accent_color", rhs: color(spec.palette.accent, fallback.palette.accent) },
    { key: "gui.hover_color", rhs: color(spec.palette.hover, fallback.palette.hover) },
    { key: "gui.idle_color", rhs: color(spec.palette.idle, fallback.palette.idle) },
    { key: "gui.idle_small_color", rhs: color(spec.palette.idleSmall, fallback.palette.idleSmall) },
    { key: "gui.selected_color", rhs: color(spec.palette.selected, fallback.palette.selected) },
    { key: "gui.insensitive_color", rhs: color(spec.palette.insensitive, fallback.palette.insensitive) },
    { key: "gui.muted_color", rhs: color(spec.palette.muted, fallback.palette.muted) },
    { key: "gui.hover_muted_color", rhs: color(spec.palette.hoverMuted, fallback.palette.hoverMuted) },
    { key: "gui.text_color", rhs: color(spec.palette.text, fallback.palette.text) },
    { key: "gui.interface_text_color", rhs: color(spec.palette.interfaceText, fallback.palette.interfaceText) },
    { key: "gui.main_menu_text_color", rhs: color(spec.palette.mainMenuText, fallback.palette.mainMenuText) },

    { key: "gui.text_font", rhs: pyString(spec.typography.textFont) },
    { key: "gui.name_text_font", rhs: pyString(spec.typography.nameFont) },
    { key: "gui.interface_text_font", rhs: pyString(spec.typography.interfaceFont) },
    { key: "gui.text_size", rhs: `${Math.round(spec.typography.textSize)}` },
    { key: "gui.name_text_size", rhs: `${Math.round(spec.typography.nameSize)}` },
    { key: "gui.interface_text_size", rhs: `${Math.round(spec.typography.interfaceSize)}` },
    { key: "gui.label_text_size", rhs: `${Math.round(spec.typography.labelSize)}` },
    { key: "gui.notify_text_size", rhs: `${Math.round(spec.typography.notifySize)}` },
    { key: "gui.title_text_size", rhs: `${Math.round(spec.typography.titleSize)}` },

    { key: "gui.textbox_height", rhs: `${Math.round(spec.textbox.height + spec.textbox.marginBottom)}` },
    { key: "gui.textbox_yalign", rhs: `${spec.textbox.yalign.toFixed(6)}` },
    { key: "gui.name_xpos", rhs: `${Math.round(spec.namebox.xOffset)}` },
    { key: "gui.name_ypos", rhs: `${Math.round(spec.namebox.yOffset)}` },
    { key: "gui.name_xalign", rhs: `${spec.namebox.xalign.toFixed(1)}` },
    { key: "gui.namebox_borders", rhs: bordersTuple(nameboxBorders) },

    { key: "gui.dialogue_xpos", rhs: `${dlgX}` },
    { key: "gui.dialogue_ypos", rhs: `${Math.round(spec.textbox.paddingTop)}` },
    { key: "gui.dialogue_width", rhs: `${dlgWidth}` },
    { key: "gui.dialogue_text_xalign", rhs: alignVal(spec.textbox.textAlign) },

    { key: "gui.choice_button_width", rhs: `${Math.round(spec.choice.width)}` },
    { key: "gui.choice_spacing", rhs: `${Math.round(spec.choice.spacing)}` },
    { key: "gui.choice_button_borders", rhs: bordersTuple(choiceBorders) },
    { key: "gui.choice_button_text_xalign", rhs: alignVal(spec.choice.textAlign) },
    { key: "gui.choice_button_text_idle_color", rhs: color(spec.choice.idle.textColor, fallback.choice.idle.textColor) },
    { key: "gui.choice_button_text_hover_color", rhs: color(spec.choice.hover.textColor, fallback.choice.hover.textColor) },

    { key: "gui.quick_button_text_size", rhs: `${Math.round(spec.quickMenu.fontSize)}` },
    { key: "gui.quick_button_text_idle_color", rhs: color(spec.quickMenu.idleColor, fallback.quickMenu.idleColor) },
    { key: "gui.quick_button_text_selected_color", rhs: color(spec.quickMenu.selectedColor, fallback.quickMenu.selectedColor) },

    { key: "gui.navigation_xpos", rhs: `${Math.round(spec.overlays.navigationXpos)}` },
    { key: "gui.navigation_spacing", rhs: `${Math.round(spec.overlays.navigationSpacing)}` },
    { key: "gui.frame_borders", rhs: bordersTuple(frameBorders) },
    { key: "gui.confirm_frame_borders", rhs: bordersTuple([Math.max(confirmMin, frameBorders[0]), Math.max(confirmMin, frameBorders[1]), Math.max(confirmMin, frameBorders[2]), Math.max(confirmMin, frameBorders[3])]) },
    {key:"gui.notify_ypos",rhs:String(Math.round(spec.notify.y??45))},
    { key: "gui.notify_frame_borders", rhs: bordersTuple(notifyBorders) },
    { key: "gui.slot_button_borders", rhs: bordersTuple(slotBorders) },
  ];
}

export function formatGuiRpyPreview(defines: GuiDefineEntry[]): string {
  return [
    `## Ren'Py Studio가 game/gui.rpy에 안전하게 패치할 변수 목록 (${defines.length}개)`,
    `## 기존 주석, 줄바꿈(CRLF), @gui.variant 블록은 그대로 보존됩니다.`,
    ``,
    ...defines.map((d) => `define ${d.key} = ${d.rhs}`),
    ``,
  ].join("\n");
}

export function compileGuiStylesRpy(spec: GuiThemeSpec): string {
  const sh = spec.typography.textShadow;
  const lineSpacing = Math.max(0, Math.round((spec.typography.lineHeight - 1.15) * spec.typography.textSize));
  const outlineHex = rgbaToHex6(sh.color);
  const outlineWidth = sh.enabled ? Math.max(1, Math.min(4, Math.round((Math.abs(sh.x) + Math.abs(sh.y)) / 2) || 1)) : 0;
  const outlineTuple = `[(${outlineWidth}, "${outlineHex}", ${Math.round(sh.x)}, ${Math.round(sh.y)})]`;

  const lines = [
    `## Auto-generated by Ren'Py Studio GUI Designer`,
    `## screens.rpy 원본을 수정하지 않고 글자와 배치 스타일을 오버라이드합니다.`,
    ``,
    `init offset = 1`,
    ``,
    `style say_dialogue:`,
    `    line_spacing ${lineSpacing}`,
    `    text_align ${spec.textbox.textAlign === "center" ? "0.5" : spec.textbox.textAlign === "right" ? "1.0" : "0.0"}`,
  ];
  if (sh.enabled) {
    lines.push(`    outlines ${outlineTuple}`);
  }
  lines.push(``);
  lines.push(`style say_label:`);
  lines.push(`    color "${rgbaToHex6(spec.namebox.color)}"`);
  if (sh.enabled) {
    lines.push(`    outlines ${outlineTuple}`);
  }
  lines.push(``);
  lines.push(`style choice_button_text:`);
  lines.push(`    idle_color "${rgbaToHex6(spec.choice.idle.textColor)}"`);
  lines.push(`    hover_color "${rgbaToHex6(spec.choice.hover.textColor)}"`);
  if (sh.enabled) {
    lines.push(`    outlines ${outlineTuple}`);
  }
  lines.push(``);
  if(spec.choice.x!==undefined || spec.choice.y!==undefined){
    lines.push("style choice_vbox:", "    xanchor 0.5", "    yanchor 0.5",
      "    xpos "+Math.round(spec.choice.x??spec.resolution.width/2),
      "    ypos "+Math.round(spec.choice.y??spec.resolution.height/2),"")
  }
  if(spec.notify.x!==undefined)lines.push("style notify_frame:","    xpos "+Math.round(spec.notify.x),"")
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Batch Import Filename Matching, SVG Sanitizer & Theme Pack JSON
// ---------------------------------------------------------------------------

const HOVER_FILE_RE = /hover|(?:^|_)(?:selected|focus(?:ed)?|active|over)\d*(?:_|$)/;
const IDLE_FILE_RE = /(?:^|_)(?:idle|normal|default)\d*(?:_|$)/;

export function matchGuiSlotByFileName(fileName: string): GuiSlotId | null {
  const base = fileName.replace(/\\/g, "/").split("/").pop() ?? fileName;
  const stem = base
    .replace(/\.[^.]+$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[-\s]+/g, "_");
  // 이름 전체가 같은 별칭이 우선이고, 부분 일치는 가장 긴(구체적인) 별칭을 고릅니다.
  let best: { id: GuiSlotId; score: number } | null = null;
  for (const meta of GUI_SLOT_META) {
    for (const alias of meta.aliases) {
      const score = stem === alias ? Infinity : stem.includes(alias) ? alias.length : 0;
      if (score > (best?.score ?? 0)) best = { id: meta.id, score };
    }
  }
  if (!best) return null;
  // 어떤 별칭으로 찾았든 상태 표시(hover/idle)가 어긋나는 칸에는 넣지 않습니다.
  const pair = best.id.match(/^(choice|slot)_/)?.[1];
  if (!pair) return best.id;
  if (HOVER_FILE_RE.test(stem)) return `${pair}_hover` as GuiSlotId;
  if (IDLE_FILE_RE.test(stem)) return `${pair}_idle` as GuiSlotId;
  return best.id;
}

export function sanitizeSvgCode(
  rawSvg: string,
  fallbackWidth: number,
  fallbackHeight: number,
): { ok: true; svg: string; dataUrl: string } | { ok: false; error: string } {
  const trimmed = rawSvg.trim();
  if (!trimmed) return { ok: false, error: "SVG 코드가 비어 있습니다." };
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg>/i.test(trimmed)) {
    return { ok: false, error: "<svg ...>...</svg> 형식의 올바른 SVG 코드를 입력하세요." };
  }

  // Remove script tags, foreignObject, and inline event handlers to keep SVG safe.
  let safe = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript\s*:/gi, "");

  if (!/xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(safe)) {
    safe = safe.replace(/<svg/i, `<svg xmlns="http://www.w3.org/2000/svg"`);
  }
  if (!/viewBox\s*=/i.test(safe)) {
    safe = safe.replace(/<svg/i, `<svg viewBox="0 0 ${Math.round(fallbackWidth)} ${Math.round(fallbackHeight)}"`);
  }

  const encoded = encodeURIComponent(safe)
    .replace(/'/g, "%27")
    .replace(/"/g, "%22");
  return {
    ok: true,
    svg: safe,
    dataUrl: `data:image/svg+xml;charset=utf-8,${encoded}`,
  };
}

export function exportThemePackJson(spec: GuiThemeSpec, css: string): string {
  return JSON.stringify(
    {
      format: "renpy-studio-gui-theme",
      version: 1,
      exportedAt: new Date().toISOString(),
      spec: { ...spec, sourceDefines: undefined },
      css,
    },
    null,
    2,
  );
}

/** 원격 요청이 생기지 않도록 data: 이미지나 프로젝트 안의 상대 경로만 허용합니다. */
export function isSafeGuiImageUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url) return false;
  if (/^data:/i.test(url)) return /^data:image\/[a-z0-9.+-]+[;,][^\s"\\]*$/i.test(url);
  // 앞뒤 공백은 브라우저가 떼어 내므로 " //host"도 원격 주소가 됩니다.
  if (url !== url.trim()) return false;
  return !/^[/\\]|[:"\\\u0000-\u001f]/.test(url) && !url.split("/").includes("..");
}

const SPEC_ENUMS: Record<string, readonly string[]> = {
  mode: ["solid", "gradient"],
  textAlign: ["left", "center", "right"],
  borderStyle: BORDER_STYLE_OPTIONS.map((o) => o.id),
  pattern: PATTERN_OPTIONS.map((o) => o.id),
};
const MAX_SPEC_NUMBER = 20000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isSpecNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_SPEC_NUMBER;

/** base와 같은 구조로, 타입과 형식이 맞는 값만 raw에서 가져옵니다. */
function pickLikeBase(raw: unknown, base: unknown, key: string): unknown {
  if (isRecord(base)) {
    const from = isRecord(raw) ? raw : {};
    return Object.fromEntries(Object.entries(base).map(([k, v]) => [k, pickLikeBase(from[k], v, k)]));
  }
  if (typeof base === "number") {
    if (!isSpecNumber(raw)) return base;
    if (key === "opacity" || key === "yalign") return Math.max(0, Math.min(1, raw));
    if (key === "xalign") return [0, 0.5, 1].includes(raw) ? raw : base;
    return raw;
  }
  if (typeof base === "boolean") return typeof raw === "boolean" ? raw : base;
  if (typeof raw !== "string") return base;
  if (SPEC_ENUMS[key]) return SPEC_ENUMS[key].includes(raw) ? raw : base;
  if (key === "name" || key === "presetId" || key.endsWith("Font")) return raw.trim() ? raw.slice(0, 260) : base;
  return tryParseColor(raw) ? raw : base;
}

function pickSlotOverrides(raw: unknown): GuiThemeSpec["slotOverrides"] {
  const out: GuiThemeSpec["slotOverrides"] = {};
  if (!isRecord(raw)) return out;
  for (const { id } of GUI_SLOT_META) {
    const from = raw[id];
    if (!isRecord(from) || !["css", "image", "svg"].includes(from.mode as string)) continue;
    const ov: GuiSlotOverride = { mode: from.mode as GuiSlotOverride["mode"] };
    if (isSafeGuiImageUrl(from.imageDataUrl)) ov.imageDataUrl = from.imageDataUrl;
    if (typeof from.imageFileName === "string") ov.imageFileName = from.imageFileName;
    if (isSpecNumber(from.naturalWidth) && from.naturalWidth > 0) ov.naturalWidth = from.naturalWidth;
    if (isSpecNumber(from.naturalHeight) && from.naturalHeight > 0) ov.naturalHeight = from.naturalHeight;
    if (typeof from.svgCode === "string") ov.svgCode = from.svgCode;
    if (Array.isArray(from.borders) && from.borders.length === 4 && from.borders.every((b) => isSpecNumber(b) && b >= 0)) {
      ov.borders = from.borders as [number, number, number, number];
    }
    out[id] = ov;
  }
  return out;
}

/** 외부에서 온 시안을 검사합니다. 빠졌거나 잘못된 값은 프리셋 값으로 채우고, 시안으로 볼 수 없으면 null. */
export function sanitizeGuiSpec(raw: unknown): GuiThemeSpec | null {
  if (!isRecord(raw) || raw.version !== 1) return null;
  if (!isRecord(raw.palette) || !isRecord(raw.textbox) || !isRecord(raw.resolution)) return null;
  let base = getGuiPreset(typeof raw.presetId === "string" ? raw.presetId : "");
  const { width, height } = raw.resolution;
  if (isSpecNumber(width) && isSpecNumber(height) && width >= 320 && height >= 240 && width <= 8192 && height <= 8192) {
    base = scaleGuiSpec(base, { width: Math.round(width), height: Math.round(height) });
  }
  const { slotOverrides: _unused, resolution, ...shape } = base;
  const spec = {
    ...(pickLikeBase(raw, shape, "") as Omit<GuiThemeSpec, "slotOverrides" | "resolution">),
    version: 1 as const,
    resolution,
    slotOverrides: pickSlotOverrides(raw.slotOverrides),
  };
  // 기본 프리셋에는 없는 선택 항목
  for (const box of ["choice", "notify"] as const) {
    const from = raw[box];
    if (!isRecord(from)) continue;
    for (const axis of ["x", "y"] as const) {
      if (isSpecNumber(from[axis])) spec[box][axis] = from[axis];
      else delete spec[box][axis];
    }
  }
  return spec;
}

/** 저장된 시안에 든 원래 gui.rpy 식 중 형식이 맞는 것만 꺼냅니다. */
export function pickSourceDefines(raw: unknown): GuiThemeSpec["sourceDefines"] {
  const valid = Object.entries(isRecord(raw) ? raw : {}).filter(
    ([, d]) => isRecord(d) && typeof d.rhs === "string" && typeof d.auto === "string",
  );
  return valid.length > 0 ? (Object.fromEntries(valid) as Record<string, GuiSourceDefine>) : undefined;
}

export function parseThemePackJson(raw: string): { spec: GuiThemeSpec; css: string } | null {
  try {
    const obj = JSON.parse(raw) as { spec?: unknown; css?: unknown } | null;
    const spec = sanitizeGuiSpec(obj?.spec);
    if (spec) return { spec, css: typeof obj?.css === "string" ? obj.css : serializeGuiCss(spec) };
  } catch {
    // invalid json
  }
  return null;
}
