import { useEffect, useRef, useState } from "react";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { getThemeMeta } from "../lib/themes";
import { useEditorStore } from "../store/editorStore";
import { RENPY_ASSET_MIME, type DraggedAssetPayload } from "./AssetSidebar";
import { SilkIcon } from "./SilkIcon";

const renpyLanguage = StreamLanguage.define({
  token(stream) {
    if (stream.sol()) stream.eatSpace();
    if (stream.match("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/"(?:\\.|[^"\\])*"/) || stream.match(/'(?:\\.|[^'\\])*'/)) {
      return "string";
    }
    if (
      stream.match(
        /\b(?:label|jump|call|return|menu|scene|show|hide|at|with|play|stop|queue|music|sound|voice|fadein|fadeout|loop|noloop|define|default|image|init|python|if|elif|else|while|for|in|and|or|not|pass|screen|transform|style|use|window|pause)\b/,
      )
    ) {
      return "keyword";
    }
    if (stream.match(/\b(?:Character|True|False|None|fade|dissolve|vpunch|hpunch|left|center|right|truecenter)\b/)) {
      return "atom";
    }
    if (stream.match(/^\$/)) return "operator";
    if (stream.match(/\b\d+(?:\.\d+)?\b/)) return "number";
    if (stream.match(/[A-Za-z_][A-Za-z0-9_]*/)) return "variableName";
    stream.next();
    return null;
  },
});

const lightHighlight = HighlightStyle.define([
  { tag: tags.comment, color: "#008000", fontStyle: "italic" },
  { tag: tags.string, color: "#a31515" },
  { tag: tags.keyword, color: "#0000c0", fontWeight: "700" },
  { tag: tags.atom, color: "#007a7a", fontWeight: "600" },
  { tag: tags.number, color: "#800080" },
  { tag: tags.operator, color: "#795e26", fontWeight: "700" },
  { tag: tags.variableName, color: "#111827" },
]);

const darkHighlight = HighlightStyle.define([
  { tag: tags.comment, color: "#7ee787", fontStyle: "italic" },
  { tag: tags.string, color: "#f9c97a" },
  { tag: tags.keyword, color: "#67c8ff", fontWeight: "700" },
  { tag: tags.atom, color: "#5eead4", fontWeight: "600" },
  { tag: tags.number, color: "#d8b4fe" },
  { tag: tags.operator, color: "#fda4af", fontWeight: "700" },
  { tag: tags.variableName, color: "#f1f5f9" },
]);

function makeEditorTheme(isDark: boolean) {
  return EditorView.theme(
    {
      "&": {
        backgroundColor: "var(--ui-code-bg)",
        color: "var(--ui-code-text)",
        height: "100%",
      },
      ".cm-gutters": {
        backgroundColor: "var(--ui-code-gutter-bg)",
        color: "var(--ui-code-gutter-text)",
        borderRight: "1px solid var(--ui-border)",
      },
      ".cm-activeLine": { backgroundColor: "var(--ui-code-active-line)" },
      ".cm-activeLineGutter": {
        backgroundColor: "var(--ui-code-active-gutter)",
        color: "var(--ui-accent)",
        fontWeight: "700",
      },
      ".cm-cursor": { borderLeftColor: "var(--ui-code-text)", borderLeftWidth: "2px" },
      ".cm-selectionBackground, ::selection": { backgroundColor: "var(--ui-code-selection) !important" },
      ".cm-tooltip-autocomplete": {
        backgroundColor: "var(--ui-surface)",
        border: "1px solid var(--ui-border-strong)",
        color: "var(--ui-text)",
      },
      ".cm-tooltip-autocomplete ul li[aria-selected]": {
        backgroundColor: "var(--ui-selection-bg)",
        color: "var(--ui-selection-text)",
      },
    },
    { dark: isDark },
  );
}

interface DropSuggestion {
  title: string;
  code: string;
  desc: string;
}

interface PendingDrop {
  line: number;
  indent: number;
  x: number;
  y: number;
  assetName: string;
  suggestions: DropSuggestion[];
}

function buildSuggestions(payload: DraggedAssetPayload, indent: number): DropSuggestion[] {
  const pad = " ".repeat(indent);
  if (payload.kind === "image") {
    if (payload.isBg) {
      return [
        { title: "배경 전환 (fade)", code: `${pad}scene ${payload.spec}\n${pad}with fade`, desc: "이전 캐릭터를 정리하고 페이드 전환" },
        { title: "배경 전환 (dissolve)", code: `${pad}scene ${payload.spec} with dissolve`, desc: "한 줄 인라인 디졸브 전환" },
        { title: "배경 즉시 교체", code: `${pad}scene ${payload.spec}`, desc: "전환 효과 없이 즉시 변경" },
        { title: "이미지 정의 추가", code: `image ${payload.spec} = "${payload.relPath}"`, desc: "상단 정의용 image 구문" },
      ];
    }
    return [
      { title: "중앙에 등장 (dissolve)", code: `${pad}show ${payload.spec} at center with dissolve`, desc: "기본 중앙 배치 + 부드러운 등장" },
      { title: "왼쪽에 등장 (left)", code: `${pad}show ${payload.spec} at left with dissolve`, desc: "좌측 스탠딩 배치" },
      { title: "오른쪽에 등장 (right)", code: `${pad}show ${payload.spec} at right with dissolve`, desc: "우측 스탠딩 배치" },
      { title: "표정만 교체", code: `${pad}show ${payload.spec}`, desc: "현재 위치 그대로 표정/복장 변경" },
      { title: "배경으로 사용 (scene)", code: `${pad}scene ${payload.spec} with fade`, desc: "전체 화면 배경으로 표시" },
    ];
  }
  if (payload.kind === "audio") {
    return [
      { title: "BGM 재생 (fadein 1.0)", code: `${pad}play music "${payload.relPath}" fadein 1.0`, desc: "반복 재생 배경음악으로 삽입" },
      { title: "효과음 1회 재생 (SFX)", code: `${pad}play sound "${payload.relPath}"`, desc: "한 번 재생되는 효과음" },
      { title: "BGM 전환 정지", code: `${pad}stop music fadeout 1.5`, desc: "기존 배경음악을 서서히 정지" },
    ];
  }
  return [
    { title: "대사 줄 삽입", code: `${pad}${payload.varName} "여기에 대사를 입력하세요."`, desc: `${payload.displayName}의 새 대사` },
    { title: "표정 강조 대사", code: `${pad}${payload.varName} happy "반가워!"`, desc: "표정 속성과 함께 대사" },
    { title: "연출 포함 대사 (vpunch)", code: `${pad}${payload.varName} "어?!" with vpunch`, desc: "화면 흔들림 효과 포함" },
  ];
}

export function CodeEditor() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const highlightCompartmentRef = useRef(new Compartment());
  const syncingRef = useRef(false);

  const content = useEditorStore((s) => s.content);
  const jumpRequest = useEditorStore((s) => s.jumpRequest);
  const uiTheme = useEditorStore((s) => s.uiTheme);
  const setContentFromEditor = useEditorStore((s) => s.setContentFromEditor);
  const setCursorLine = useEditorStore((s) => s.setCursorLine);
  const applyEdit = useEditorStore((s) => s.applyEdit);

  const [dragInfo, setDragInfo] = useState<{ line: number; assetName: string } | null>(null);
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const isDark = getThemeMeta(useEditorStore.getState().uiTheme).isDark;

    const completionSource = (ctx: CompletionContext) => {
      const word = ctx.matchBefore(/[\w가-힣]+/);
      if (!word && !ctx.explicit) return null;
      const idx = useEditorStore.getState().projectIndex;
      const options = [
        ...["label", "scene", "show", "hide", "with", "menu:", "jump", "call", "return", "play music", "play sound", "stop music", "define", "default", "with dissolve", "with fade", "with vpunch"].map((w) => ({
          label: w,
          type: "keyword",
        })),
        ...(idx?.characters ?? []).map((c) => ({ label: c.var_name, detail: c.display_name, type: "variable" })),
        ...(idx?.images ?? []).filter((i) => !i.is_gui).map((img) => ({ label: img.spec, detail: "image", type: "constant" })),
        ...(idx?.scripts ?? []).filter((s) => !s.rel_path.startsWith("tl/")).flatMap((s) =>
          s.labels.map((l) => ({ label: l.name, detail: s.rel_path, type: "class" })),
        ),
      ];
      return { from: word ? word.from : ctx.pos, options };
    };

    const state = EditorState.create({
      doc: useEditorStore.getState().content,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        renpyLanguage,
        highlightCompartmentRef.current.of(syntaxHighlighting(isDark ? darkHighlight : lightHighlight)),
        themeCompartmentRef.current.of(makeEditorTheme(isDark)),
        autocompletion({ override: [completionSource] }),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        EditorView.domEventHandlers({
          drop(event) {
            if (event.dataTransfer?.types.includes(RENPY_ASSET_MIME)) {
              event.preventDefault();
              return true;
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (syncingRef.current) return;
          if (update.docChanged) setContentFromEditor(update.state.doc.toString());
          if (update.selectionSet || update.docChanged) {
            const line = update.state.doc.lineAt(update.state.selection.main.head).number;
            setCursorLine(line, true);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [setContentFromEditor, setCursorLine]);

  // Dynamically reconfigure syntax highlight & theme when user switches UI theme
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const isDark = getThemeMeta(uiTheme).isDark;
    view.dispatch({
      effects: [
        highlightCompartmentRef.current.reconfigure(syntaxHighlighting(isDark ? darkHighlight : lightHighlight)),
        themeCompartmentRef.current.reconfigure(makeEditorTheme(isDark)),
      ],
    });
  }, [uiTheme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === content) return;
    syncingRef.current = true;
    view.dispatch({ changes: { from: 0, to: current.length, insert: content } });
    syncingRef.current = false;
  }, [content]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpRequest) return;
    const maxLine = view.state.doc.lines;
    const safeLine = Math.max(1, Math.min(jumpRequest.line, maxLine));
    const lineInfo = view.state.doc.line(safeLine);
    syncingRef.current = true;
    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: "center" }),
    });
    syncingRef.current = false;
  }, [jumpRequest]);

  // Keyboard shortcuts (1-5 or Esc) when suggestion popup is open
  useEffect(() => {
    if (!pendingDrop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPendingDrop(null);
      } else if (/^[1-5]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const choice = pendingDrop.suggestions[idx];
        if (choice) {
          e.preventDefault();
          void applyEdit({ op: "insert_after", after_line: pendingDrop.line, text: choice.code }, pendingDrop.line + 1);
          setPendingDrop(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingDrop, applyEdit]);

  const computeDropLine = (clientX: number, clientY: number): { line: number; indent: number } => {
    const view = viewRef.current;
    if (!view) return { line: 1, indent: 4 };
    const pos = view.posAtCoords({ x: clientX, y: clientY });
    const lineObj = pos !== null ? view.state.doc.lineAt(pos) : view.state.doc.line(view.state.doc.lines);
    const trimmed = lineObj.text.trim();
    const baseIndent = lineObj.text.match(/^\s*/)?.[0].replace(/\t/g, "    ").length ?? 0;
    const indent = trimmed.startsWith("label ") && trimmed.endsWith(":")
      ? baseIndent + 4
      : trimmed === "menu:"
        ? baseIndent + 4
        : baseIndent || (lineObj.number === 1 ? 0 : 4);
    return { line: lineObj.number, indent };
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(RENPY_ASSET_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const { line } = computeDropLine(e.clientX, e.clientY);
    setDragInfo({ line, assetName: "에셋" });
  };

  const handleDrop = (e: React.DragEvent) => {
    const raw = e.dataTransfer.getData(RENPY_ASSET_MIME);
    setDragInfo(null);
    if (!raw) return;
    e.preventDefault();
    let payload: DraggedAssetPayload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }
    const { line, indent } = computeDropLine(e.clientX, e.clientY);
    const popupW = 320;
    const popupH = 340;
    const x = Math.min(Math.max(8, e.clientX), Math.max(8, window.innerWidth - popupW - 12));
    const y = Math.min(Math.max(8, e.clientY), Math.max(8, window.innerHeight - popupH - 12));
    const assetName =
      payload.kind === "image" ? payload.spec : payload.kind === "audio" ? payload.name : payload.displayName;
    setPendingDrop({
      line,
      indent,
      x,
      y,
      assetName,
      suggestions: buildSuggestions(payload, indent),
    });
  };

  return (
    <div
      ref={wrapperRef}
      onDragOver={handleDragOver}
      onDragLeave={(e) => {
        if (!wrapperRef.current?.contains(e.relatedTarget as Node)) setDragInfo(null);
      }}
      onDrop={handleDrop}
      className="relative h-full w-full min-h-0 flex flex-col bg-[var(--ui-surface)] p-0.5"
    >
      <div className="win98-titlebar-inactive px-2 py-0.5 text-[10px] flex items-center justify-between shrink-0">
        <span className="inline-flex items-center gap-1">
          <SilkIcon name="page_code" size={12} />
          .rpy 코드 에디터 (한글 IME · 에셋 드래그 삽입)
        </span>
        <span className="font-mono hidden sm:inline">Ctrl+Space</span>
      </div>

      {dragInfo && (
        <div className="px-2 py-0.5 ui-tip text-[10px] font-bold flex items-center gap-1 shrink-0">
          <SilkIcon name="bullet_go" size={12} />
          L{dragInfo.line} 아래에 삽입 — 놓으면 추천 코드 선택 창이 열립니다
        </div>
      )}

      <div ref={containerRef} className="win98-inset flex-1 min-h-0 overflow-hidden" />

      {/* Smart Asset Drop Recommendation Popup */}
      {pendingDrop && (
        <div
          style={{ left: pendingDrop.x, top: pendingDrop.y, maxHeight: "340px" }}
          className="window fixed z-50 w-[320px] flex flex-col overflow-hidden shadow-2xl"
        >
          <div className="title-bar !py-[2px] !px-[5px] shrink-0">
            <div className="title-bar-text flex items-center gap-1 text-[10px] truncate">
              <SilkIcon name="wand" size={12} />
              <span className="truncate">L{pendingDrop.line} 아래에 '{pendingDrop.assetName}' 삽입</span>
            </div>
            <div className="title-bar-controls">
              <button type="button" aria-label="Close" onClick={() => setPendingDrop(null)} />
            </div>
          </div>
          <div className="window-body !m-1 p-1 space-y-1 overflow-y-auto flex-1 min-h-0">
            {pendingDrop.suggestions.map((sug, idx) => (
              <button
                key={sug.title}
                type="button"
                onClick={() => {
                  void applyEdit(
                    { op: "insert_after", after_line: pendingDrop.line, text: sug.code },
                    pendingDrop.line + 1,
                  );
                  setPendingDrop(null);
                }}
                className="win98-plain-btn w-full text-left px-1.5 py-1 bg-[var(--ui-inset-bg)] text-[var(--ui-text)] border border-[var(--ui-border)] hover:bg-[var(--ui-selection-bg)] hover:text-[var(--ui-selection-text)] focus:bg-[var(--ui-selection-bg)] focus:text-[var(--ui-selection-text)] group block"
              >
                <div className="text-[10.5px] font-bold flex items-center justify-between gap-2 leading-tight">
                  <span className="truncate">{idx + 1}. {sug.title}</span>
                  <span className="text-[9px] font-normal opacity-80 shrink-0">{sug.desc}</span>
                </div>
                <pre className="text-[9.5px] font-mono opacity-90 whitespace-nowrap overflow-hidden text-ellipsis leading-snug mt-0.5">{sug.code.trim()}</pre>
              </button>
            ))}
            <div className="text-[9px] ui-muted text-right pt-0.5">숫자키 1–5 선택 · Esc 취소</div>
          </div>
        </div>
      )}
    </div>
  );
}
