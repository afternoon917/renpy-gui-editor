import { type Completion, type CompletionContext } from "@codemirror/autocomplete";
import { StreamLanguage } from "@codemirror/language";

export const guiCssLanguage = StreamLanguage.define({
  languageData: {
    commentTokens: { block: { open: "/*", close: "*/" } },
  },
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match("/*")) {
      while (!stream.eol()) {
        if (stream.match("*/")) break;
        stream.next();
      }
      return "comment";
    }
    if (stream.match(/"(?:\\.|[^"\\])*"/) || stream.match(/'(?:\\.|[^'\\])*'/)) {
      return "string";
    }
    if (stream.match(/#[0-9a-fA-F]{3,8}\b/)) {
      return "atom";
    }
    if (stream.match(/--[a-zA-Z0-9_-]+/)) {
      return "variableName";
    }
    if (stream.match(/\.[a-zA-Z_-][a-zA-Z0-9_-]*(?::[a-zA-Z-]+)?/)) {
      return "keyword";
    }
    if (stream.match(/:root\b|:[a-zA-Z-]+/)) {
      return "keyword";
    }
    if (stream.match(/[a-zA-Z-]+(?=\s*:)/)) {
      return "propertyName";
    }
    if (stream.match(/-?\d+(?:\.\d+)?(?:px|deg|%|em|rem)?\b/)) {
      return "number";
    }
    if (stream.match(/[a-zA-Z-]+(?=\()/)) {
      return "atom";
    }
    stream.next();
    return null;
  },
});

const GUI_CSS_COMPLETIONS: Completion[] = [
  { label: ".textbox", type: "class", detail: "대사창 스타일" },
  { label: ".namebox", type: "class", detail: "화자 이름표 스타일" },
  { label: ".dialogue", type: "class", detail: "대사 본문 텍스트" },
  { label: ".choice-button", type: "class", detail: "선택지 기본 상태" },
  { label: ".choice-button:hover", type: "class", detail: "선택지 호버 상태" },
  { label: ".quick-menu", type: "class", detail: "퀵 메뉴 기본" },
  { label: ".quick-menu:hover", type: "class", detail: "퀵 메뉴 호버" },
  { label: ".main-menu-overlay", type: "class", detail: "메인 메뉴 오버레이" },
  { label: ".game-menu-overlay", type: "class", detail: "게임 메뉴 오버레이" },
  { label: ".frame", type: "class", detail: "확인 팝업/일반 프레임" },
  { label: ".notify", type: "class", detail: "상단 알림 토스트" },
  { label: "--renpy-pattern: letter;", type: "property", detail: "편지지 · 봉투" },
  { label: "--renpy-pattern: tide;", type: "property", detail: "파도 · 물방울" },
  { label: "--renpy-pattern: charcoal;", type: "property", detail: "목탄 · 스케치" },
  { label: "--renpy-pattern: glass;", type: "property", detail: "유리 광택 패턴" },
  { label: "--renpy-pattern: scanlines;", type: "property", detail: "사이버 스캔라인" },
  { label: "--renpy-pattern: dots;", type: "property", detail: "도트 망점 패턴" },
  { label: "--renpy-pattern: corner-frame;", type: "property", detail: "HUD 코너 브래킷" },
  { label: "--renpy-pattern: double-line;", type: "property", detail: "이중 내부 테두리" },
  { label: "--renpy-pattern: none;", type: "property", detail: "패턴 없음" },
  { label: "background: linear-gradient(135deg, rgba(11,19,43,0.9), rgba(20,40,80,0.9));", type: "property", detail: "그라디언트 배경" },
  { label: "border: 2px solid #38bdf8;", type: "property", detail: "테두리" },
  { label: "border-radius: 16px;", type: "property", detail: "둥근 모서리" },
  { label: "box-shadow: 0px 6px 18px rgba(0, 0, 0, 0.5);", type: "property", detail: "바깥 그림자" },
  { label: "text-shadow: 1px 1px 2px #000000cc;", type: "property", detail: "텍스트 그림자/외곽선" },
  { label: "padding: 48px 52px 24px 52px;", type: "property", detail: "내부 여백" },
  { label: "var(--gui-accent)", type: "variable", detail: "테마 강조 색상" },
  { label: "var(--gui-text)", type: "variable", detail: "대사 텍스트 색상" },
  { label: "var(--gui-hover)", type: "variable", detail: "호버 색상" },
];

export function guiCssCompletionSource(context: CompletionContext) {
  const word = context.matchBefore(/[\w.:-]+/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from,
    options: GUI_CSS_COMPLETIONS,
  };
}
