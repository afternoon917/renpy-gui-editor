import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  indentWithTab,
  selectAll as cmSelectAll,
  toggleComment,
} from "@codemirror/commands";
import { HighlightStyle, indentUnit, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { closeSearchPanel, highlightSelectionMatches, openSearchPanel, search, searchKeymap, searchPanelOpen } from "@codemirror/search";
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField, Text } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { computeRovingIndex, isImeComposing, isTextInputElement } from "../lib/a11y";
import { computeInsertPosition } from "../lib/insertPosition";
import { onModalOpened } from "../lib/modalState";
import { motionMs } from "../lib/motion";
import { placeSnippet } from "../lib/snippetPlacement";
import { getThemeMeta } from "../lib/themes";
import { getCssZoomFactor } from "../lib/uiScale";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { RENPY_ASSET_MIME, type DraggedAssetPayload } from "./AssetSidebar";
import { SilkIcon } from "./SilkIcon";

let lastConsumedArrivalToken = 0;

const setArrivalLinesEffect = StateEffect.define<{
  from: number;
  to: number;
  tone: "default" | "subtle";
}>();
const clearArrivalLinesEffect = StateEffect.define<null>();

const arrivalHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const eff of tr.effects) {
      if (eff.is(clearArrivalLinesEffect)) {
        return Decoration.none;
      }
      if (eff.is(setArrivalLinesEffect)) {
        const { from, to, tone } = eff.value;
        const doc = tr.state.doc;
        const startLine = Math.max(1, Math.min(from, doc.lines));
        const endLine = Math.max(startLine, Math.min(to, startLine + 19, doc.lines));
        const builder = new RangeSetBuilder<Decoration>();
        const lineDeco = Decoration.line({
          class: tone === "subtle" ? "cm-arrival-line cm-arrival-line-subtle" : "cm-arrival-line",
        });
        for (let ln = startLine; ln <= endLine; ln++) {
          builder.add(doc.line(ln).from, doc.line(ln).from, lineDeco);
        }
        next = builder.finish();
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const renpyLanguage = StreamLanguage.define({
  languageData: {
    commentTokens: { line: "#" },
  },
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

const NO_DROP_POSITION = "이 위치에는 장면 코드를 넣을 수 없습니다. 라벨 안쪽 줄에 놓으세요.";

interface PendingDrop {
  /** 장면 코드가 들어갈 자리의 앞줄. 파일 위쪽에 들어가는 정의만 가능하면 null */
  afterLine: number | null;
  /** 놓은 줄 */
  line: number;
  x: number;
  y: number;
  assetName: string;
  suggestions: DropSuggestion[];
}

function buildSuggestions(payload: DraggedAssetPayload): DropSuggestion[] {
  if (payload.kind === "image") {
    if (payload.isBg) {
      return [
        { title: "배경 전환 (fade)", code: `scene ${payload.spec}\nwith fade`, desc: "이전 캐릭터 정리 + 페이드" },
        { title: "배경 전환 (dissolve)", code: `scene ${payload.spec} with dissolve`, desc: "한 줄 인라인 디졸브" },
        { title: "배경 즉시 교체", code: `scene ${payload.spec}`, desc: "전환 효과 없음" },
        { title: "이미지 정의 추가", code: `image ${payload.spec} = "${payload.relPath}"`, desc: "상단 정의용 image 구문" },
      ];
    }
    return [
      { title: "중앙에 등장 (dissolve)", code: `show ${payload.spec} at center with dissolve`, desc: "기본 중앙 배치" },
      { title: "왼쪽에 등장 (left)", code: `show ${payload.spec} at left with dissolve`, desc: "좌측 스탠딩 배치" },
      { title: "오른쪽에 등장 (right)", code: `show ${payload.spec} at right with dissolve`, desc: "우측 스탠딩 배치" },
      { title: "표정만 교체", code: `show ${payload.spec}`, desc: "현재 위치 그대로 교체" },
      { title: "배경으로 사용 (scene)", code: `scene ${payload.spec} with fade`, desc: "전체 화면 배경" },
    ];
  }
  if (payload.kind === "audio") {
    return [
      { title: "BGM 재생 (fadein 1.0)", code: `play music "${payload.relPath}" fadein 1.0`, desc: "반복 재생 배경음악" },
      { title: "효과음 1회 재생 (SFX)", code: `play sound "${payload.relPath}"`, desc: "단발 효과음" },
      { title: "BGM 전환 정지", code: `stop music fadeout 1.5`, desc: "배경음악 서서히 정지" },
    ];
  }
  return [
    { title: "대사 줄 삽입", code: `${payload.varName} "여기에 대사를 입력하세요."`, desc: `${payload.displayName}의 새 대사` },
    { title: "표정 강조 대사", code: `${payload.varName} happy "반가워!"`, desc: "표정 속성 포함" },
    { title: "연출 포함 대사 (vpunch)", code: `${payload.varName} "어?!" with vpunch`, desc: "화면 흔들림 효과" },
  ];
}

export function CodeEditor() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dropMenuRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const highlightCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());
  const wrap = useLayoutStore(s => s.wrapLines);
  const block = useEditorStore(s => s.selectedBlockIndex === null ? null : s.blocks[s.selectedBlockIndex]);
  const wrapMode = useRef(new Compartment());
  const blockHighlight = useRef(new Compartment());
  const syncingRef = useRef(false);
  const tabFocusModeRef = useRef(false);

  const content = useEditorStore((s) => s.content);
  const activeFile = useEditorStore((s) => s.activeFile);
  const encodingWarning = useEditorStore((s) => s.encodingWarning);
  const jumpRequest = useEditorStore((s) => s.jumpRequest);
  const arrival = useEditorStore((s) => s.arrival);
  const uiTheme = useEditorStore((s) => s.uiTheme);
  const setContentFromEditor = useEditorStore((s) => s.setContentFromEditor);
  const lastJumpTokenRef = useRef<number | null>(null);
  const lastRestoreTokenRef = useRef<number | null>(null);
  const arrivalTimerRef = useRef<number | null>(null);
  const selectionRestore = useEditorStore((s) => s.selectionRestore);
  const clearFocusRequest = useUiOverlayStore((s) => s.clearFocusRequest);
  const setCursorPos = useEditorStore((s) => s.setCursorPos);
  const setStatus = useEditorStore((s) => s.setStatus);
  const applyEdit = useEditorStore((s) => s.applyEdit);

  const focusRequest = useUiOverlayStore((s) => s.focusRequest);
  const announce = useUiOverlayStore((s) => s.announce);

  const [tabFocusMode, setTabFocusMode] = useState(false);
  const [dragInfo, setDragInfo] = useState<{ line: number; afterLine: number | null } | null>(null);
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const [activeDropIdx, setActiveDropIdx] = useState(0);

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

    const storeInit = useEditorStore.getState();
    lastJumpTokenRef.current = storeInit.jumpRequest?.token ?? null;
    lastRestoreTokenRef.current = storeInit.selectionRestore?.token ?? null;
    const cmDoc = Text.of(storeInit.content.split(/\r\n|\r|\n/));
    const safeInitLine = Math.max(1, Math.min(storeInit.cursorLine, cmDoc.lines));
    const initLineObj = cmDoc.line(safeInitLine);
    const initPos = initLineObj.from + Math.max(0, Math.min(storeInit.cursorCol - 1, initLineObj.length));
    const isReadOnlyInit = Boolean(storeInit.encodingWarning);

    const state = EditorState.create({
      doc: cmDoc,
      selection: { anchor: initPos },
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        indentUnit.of("    "),
        EditorState.tabSize.of(4),
        renpyLanguage,
        readOnlyCompartmentRef.current.of([
          EditorState.readOnly.of(isReadOnlyInit),
          EditorView.editable.of(!isReadOnlyInit),
        ]),
        highlightCompartmentRef.current.of(syntaxHighlighting(isDark ? darkHighlight : lightHighlight)),
        themeCompartmentRef.current.of(makeEditorTheme(isDark)),
        EditorState.phrases.of({
          Find: "찾기",
          Replace: "바꾸기",
          next: "다음",
          previous: "이전",
          all: "모두 선택",
          "match case": "대소문자 구분",
          regexp: "정규식",
          "by word": "단어 단위",
          replace: "바꾸기",
          "replace all": "모두 바꾸기",
          close: "닫기",
          "current match": "현재 일치 항목",
          "replaced $ matches": "$개 항목 바꿈",
          "replaced match on line $": "$번 줄 항목 바꿈",
          "on line": "줄 위치",
          "Go to line": "줄로 이동",
          go: "이동",
        }),
        search({ top: true }),
        highlightSelectionMatches(),
        autocompletion({ override: [completionSource] }),
        keymap.of([
          {
            key: "Mod-z",
            run: () => {
              useEditorStore.getState().undo();
              return true;
            },
          },
          {
            key: "Mod-y",
            run: () => {
              useEditorStore.getState().redo();
              return true;
            },
          },
          {
            key: "Mod-Shift-z",
            run: () => {
              useEditorStore.getState().redo();
              return true;
            },
          },
          {
            key: "Mod-m",
            run: () => {
              const next = !tabFocusModeRef.current;
              tabFocusModeRef.current = next;
              setTabFocusMode(next);
              setStatus(next ? "Tab 키 모드: 포커스 이동 (Ctrl+M 해제)" : "Tab 키 모드: 들여쓰기 (Ctrl+M 전환)");
              return true;
            },
          },
          {
            key: "Escape",
            run: (view) => {
              if (searchPanelOpen(view.state)) {
                closeSearchPanel(view);
                return true;
              }
              wrapperRef.current?.focus();
              return true;
            },
          },
          {
            key: "Tab",
            run: (view) => {
              if (tabFocusModeRef.current) return false;
              return indentWithTab.run!(view);
            },
            shift: (view) => {
              if (tabFocusModeRef.current) return false;
              return indentWithTab.shift!(view);
            },
          },
          {
            key: "Mod-/",
            run: toggleComment,
          },
          ...searchKeymap.filter((b) => b.key !== "Mod-g" && b.key !== "Mod-Shift-l"),
          ...defaultKeymap,
        ]),
        wrapMode.current.of(EditorView.lineWrapping),
        blockHighlight.current.of([]),
        arrivalHighlightField,
        EditorView.domEventHandlers({
          drop(event) {
            if (event.dataTransfer?.types.includes(RENPY_ASSET_MIME)) {
              event.preventDefault();
              return true;
            }
            return false;
          },
          compositionend() {
            useEditorStore.getState().markCompositionEnd();
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (syncingRef.current) return;
          if (update.docChanged) {
            if (arrivalTimerRef.current !== null) {
              window.clearTimeout(arrivalTimerRef.current);
              arrivalTimerRef.current = null;
            }
            if (update.view.state.field(arrivalHighlightField, false)?.size) {
              window.queueMicrotask(() => {
                if (viewRef.current === update.view) {
                  update.view.dispatch({ effects: clearArrivalLinesEffect.of(null) });
                }
              });
            }
            let changeCount = 0;
            let firstFrom = 0;
            let lastTo = 0;
            let deletedLen = 0;
            let insertedLen = 0;
            update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
              if (changeCount === 0) firstFrom = fromA;
              lastTo = toA;
              deletedLen += toA - fromA;
              insertedLen += inserted.length;
              changeCount += 1;
            });
            let kind: "type" | "delete" | "other" = "other";
            if (changeCount === 1) {
              const isType = update.transactions.some((tr) => tr.isUserEvent("input.type"));
              const isDelete = update.transactions.some(
                (tr) =>
                  tr.isUserEvent("delete.backward") ||
                  tr.isUserEvent("delete.forward") ||
                  tr.isUserEvent("delete"),
              );
              if (isType) kind = "type";
              else if (isDelete) kind = "delete";
            }
            const sel = update.state.selection.main;
            setContentFromEditor(update.state.doc.toString(), {
              from: firstFrom,
              to: lastTo,
              insertedLen,
              deletedLen,
              kind,
              composing: update.view.composing,
              selectionAnchor: sel.anchor,
              selectionHead: sel.head,
            });
          }
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const lineObj = update.state.doc.lineAt(head);
            setCursorPos(lineObj.number, head - lineObj.from + 1, true);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;
    if (safeInitLine > 1) {
      view.dispatch({ effects: EditorView.scrollIntoView(initPos, { y: "center" }) });
    }
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [setContentFromEditor, setCursorPos, setStatus]);

  // Dynamically reconfigure read-only state when non-UTF-8 warning toggles
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const locked = Boolean(encodingWarning);
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure([
        EditorState.readOnly.of(locked),
        EditorView.editable.of(!locked),
      ]),
    });
  }, [encodingWarning]);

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
    const nextDoc = Text.of(content.split(/\r\n|\r|\n/));
    const nextText = nextDoc.toString();
    const current = view.state.doc.toString();
    if (current === nextText) return;
    const clamp = (pos: number) => Math.max(0, Math.min(pos, nextDoc.length));
    const st = useEditorStore.getState();
    const restore = st.selectionRestore;
    const shouldRestore = Boolean(restore && restore.token !== lastRestoreTokenRef.current);
    const jump = st.jumpRequest;
    const shouldJump = Boolean(!shouldRestore && jump && jump.token !== lastJumpTokenRef.current);

    let nextAnchor: number;
    let nextHead: number;
    let scrollEffect: ReturnType<typeof EditorView.scrollIntoView> | undefined;

    if (shouldRestore && restore) {
      lastRestoreTokenRef.current = restore.token;
      nextAnchor = clamp(restore.anchor);
      nextHead = clamp(restore.head);
      scrollEffect = EditorView.scrollIntoView(nextHead, { y: "nearest" });
    } else if (shouldJump && jump) {
      lastJumpTokenRef.current = jump.token;
      const safeLine = Math.max(1, Math.min(jump.line, nextDoc.lines));
      const lineInfo = nextDoc.line(safeLine);
      nextAnchor = lineInfo.from;
      nextHead = lineInfo.from;
      scrollEffect = EditorView.scrollIntoView(nextHead, { y: "center" });
    } else {
      const prevSel = view.state.selection.main;
      nextAnchor = clamp(prevSel.anchor);
      nextHead = clamp(prevSel.head);
    }

    syncingRef.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: nextText },
      selection: { anchor: nextAnchor, head: nextHead },
      // These ranges belong to the old text and may lie past its new end; the highlight effect redraws them.
      effects: blockHighlight.current.reconfigure([]),
      scrollIntoView: Boolean(scrollEffect),
    });
    syncingRef.current = false;

    let rafId: number | null = null;
    if (scrollEffect) {
      const doc = view.state.doc;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (viewRef.current === view && view.state.doc.eq(doc)) {
          view.dispatch({ effects: scrollEffect });
        }
      });
    }

    if (!shouldRestore && !shouldJump) {
      const lineObj = view.state.doc.lineAt(nextHead);
      const nextCol = nextHead - lineObj.from + 1;
      const latest = useEditorStore.getState();
      if (lineObj.number !== latest.cursorLine || nextCol !== latest.cursorCol) {
        setCursorPos(lineObj.number, nextCol, true);
      }
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [content, setCursorPos]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !selectionRestore || selectionRestore.token === lastRestoreTokenRef.current) return;
    lastRestoreTokenRef.current = selectionRestore.token;
    const maxLen = view.state.doc.length;
    const clamp = (pos: number) => Math.max(0, Math.min(pos, maxLen));
    const nextHead = clamp(selectionRestore.head);
    syncingRef.current = true;
    view.dispatch({
      selection: { anchor: clamp(selectionRestore.anchor), head: nextHead },
      effects: EditorView.scrollIntoView(nextHead, { y: "nearest" }),
    });
    syncingRef.current = false;
  }, [selectionRestore]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpRequest) return;
    if (jumpRequest.token === lastJumpTokenRef.current) return;
    lastJumpTokenRef.current = jumpRequest.token;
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

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (!arrival) {
      if (arrivalTimerRef.current !== null) {
        window.clearTimeout(arrivalTimerRef.current);
        arrivalTimerRef.current = null;
      }
      view.dispatch({ effects: clearArrivalLinesEffect.of(null) });
      return;
    }
    if (arrival.file !== activeFile) return;
    if (arrival.token <= lastConsumedArrivalToken) return;
    if (Date.now() - arrival.at > 3000) {
      lastConsumedArrivalToken = arrival.token;
      return;
    }
    lastConsumedArrivalToken = arrival.token;
    if (arrivalTimerRef.current !== null) {
      window.clearTimeout(arrivalTimerRef.current);
      arrivalTimerRef.current = null;
    }
    const maxLine = view.state.doc.lines;
    const from = Math.max(1, Math.min(arrival.from, maxLine));
    const to = Math.max(from, Math.min(arrival.to, from + 19, maxLine));
    view.dispatch({
      effects: setArrivalLinesEffect.of({ from, to, tone: arrival.tone }),
    });
    arrivalTimerRef.current = window.setTimeout(() => {
      arrivalTimerRef.current = null;
      if (viewRef.current === view) {
        view.dispatch({ effects: clearArrivalLinesEffect.of(null) });
      }
    }, motionMs("mark"));
  }, [arrival, activeFile, content]);

  useEffect(() => {
    return () => {
      if (arrivalTimerRef.current !== null) {
        window.clearTimeout(arrivalTimerRef.current);
        arrivalTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: wrapMode.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const lines = [];
    const marker = Decoration.line({ class: "cm-block-range" });
    const drop = Decoration.line({ class: "cm-asset-drop" });
    for (let i = block?.start_line ?? 1; i <= Math.min(block?.end_line ?? 0, view.state.doc.lines); i++) {
      lines.push(marker.range(view.state.doc.line(i).from));
    }
    const dropLine = dragInfo?.afterLine ?? dragInfo?.line;
    if (dropLine && dropLine <= view.state.doc.lines) {
      lines.push(drop.range(view.state.doc.line(dropLine).from));
    }
    view.dispatch({ effects: blockHighlight.current.reconfigure(EditorView.decorations.of(Decoration.set(lines, true))) });
  }, [block, content, dragInfo]);

  // Cross-pane focus requests
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !focusRequest) return;
    if (focusRequest.target === "code") {
      view.focus();
      clearFocusRequest();
    } else if (focusRequest.target === "code-search" || focusRequest.target === "code-replace") {
      view.focus();
      openSearchPanel(view);
      if (focusRequest.target === "code-replace") {
        view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]')?.focus();
      }
      clearFocusRequest();
    }
  }, [focusRequest, clearFocusRequest]);

  // APG Menu focus + outside click dismissal for DnD popup
  useEffect(() => {
    if (!pendingDrop) return;
    setActiveDropIdx(0);
    const timer = window.setTimeout(() => {
      dropMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[0]?.focus();
    }, 0);

    const onPointerDown = (e: PointerEvent) => {
      if (dropMenuRef.current && !dropMenuRef.current.contains(e.target as Node)) {
        setPendingDrop(null);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    const stopModalWatch = onModalOpened(() => setPendingDrop(null));
    return () => {
      window.clearTimeout(timer);
      stopModalWatch();
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [pendingDrop]);

  const applyDropSuggestion = (choice: DropSuggestion | undefined) => {
    if (!pendingDrop || !choice) return;
    const line = pendingDrop.line;
    setPendingDrop(null);
    const { content: source } = useEditorStore.getState();
    const place = placeSnippet(source, line, choice.code, {});
    if (!place) {
      setStatus(NO_DROP_POSITION);
      announce(NO_DROP_POSITION);
    } else {
      const note = place.where === "top" ? "이미지 정의를 파일 위쪽에 넣었습니다" : computeInsertPosition(source, line)?.note;
      void applyEdit({ op: "insert_after", after_line: place.afterLine, text: place.text }, place.focusLine).then((ok) => {
        if (ok && note) setStatus(note);
      });
    }
    window.setTimeout(() => viewRef.current?.focus(), 0);
  };

  const onDropMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!pendingDrop || isImeComposing(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setPendingDrop(null);
      viewRef.current?.focus();
      return;
    }
    if (/^[1-5]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      if (pendingDrop.suggestions[idx]) {
        e.preventDefault();
        applyDropSuggestion(pendingDrop.suggestions[idx]);
      }
      return;
    }
    const next = computeRovingIndex(activeDropIdx, pendingDrop.suggestions.length, e.key, {
      orientation: "vertical",
      wrap: true,
    });
    if (next !== null) {
      e.preventDefault();
      setActiveDropIdx(next);
      const btns = dropMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      btns?.[next]?.focus();
    }
  };

  const computeDropLine = (clientX: number, clientY: number): number => {
    const view = viewRef.current;
    if (!view) return 1;
    const pos = view.posAtCoords({ x: clientX, y: clientY });
    return pos !== null ? view.state.doc.lineAt(pos).number : view.state.doc.lines;
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(RENPY_ASSET_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const line = computeDropLine(e.clientX, e.clientY);
    if (dragInfo?.line === line) return;
    setDragInfo({ line, afterLine: computeInsertPosition(useEditorStore.getState().content, line)?.afterLine ?? null });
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
    const line = computeDropLine(e.clientX, e.clientY);
    const pos = computeInsertPosition(useEditorStore.getState().content, line);
    const suggestions = buildSuggestions(payload).filter((s) => pos || s.code.startsWith("image "));
    if (suggestions.length === 0) {
      setStatus(NO_DROP_POSITION);
      announce(NO_DROP_POSITION);
      return;
    }
    const z = getCssZoomFactor();
    const popupW = 324;
    const popupH = 320;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const x = Math.min(Math.max(8, e.clientX / z), Math.max(8, vw - popupW - 12));
    const y = Math.min(Math.max(8, e.clientY / z), Math.max(8, vh - popupH - 12));
    const assetName =
      payload.kind === "image" ? payload.spec : payload.kind === "audio" ? payload.name : payload.displayName;
    setPendingDrop({
      line,
      afterLine: pos?.afterLine ?? null,
      x,
      y,
      assetName,
      suggestions,
    });
  };

  const openCodeContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    // Allow .cm-search inputs to use global text-edit menu
    if (isTextInputElement(e.target) && (e.target as HTMLElement).closest(".cm-search")) return;
    const view = viewRef.current;
    if (!view) return;
    e.preventDefault();
    e.stopPropagation();

    // Move caret to clicked position if click is outside current selection
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    const sel = view.state.selection.main;
    if (pos !== null && (pos < sel.from || pos > sel.to)) {
      view.dispatch({ selection: { anchor: pos } });
    }
    const curSel = view.state.selection.main;
    const hasSel = curSel.to > curSel.from;
    const selectedText = hasSel ? view.state.sliceDoc(curSel.from, curSel.to) : "";
    const curLineNum = view.state.doc.lineAt(curSel.head).number;

    const es = useEditorStore.getState();
    const os = useUiOverlayStore.getState();

    os.openContextMenu({
      x: e.clientX,
      y: e.clientY,
      label: "코드 편집기 메뉴",
      items: [
        {
          id: "cm-cut",
          label: "잘라내기",
          shortcut: "Ctrl+X",
          icon: "content_cut",
          disabled: view.state.readOnly || !hasSel,
          onSelect: () => {
            void navigator.clipboard?.writeText(selectedText).catch(() => {});
            view.dispatch(view.state.replaceSelection(""));
            view.focus();
          },
        },
        {
          id: "cm-copy",
          label: "복사",
          shortcut: "Ctrl+C",
          icon: "page_copy",
          disabled: !hasSel,
          onSelect: () => {
            void navigator.clipboard?.writeText(selectedText).catch(() => {});
            view.focus();
          },
        },
        {
          id: "cm-paste",
          label: "붙여넣기",
          shortcut: "Ctrl+V",
          icon: "content_paste",
          disabled: view.state.readOnly,
          onSelect: () => {
            void navigator.clipboard
              ?.readText()
              .then((text) => {
                if (!text || view.state.readOnly) return;
                view.dispatch(view.state.replaceSelection(text));
                view.focus();
              })
              .catch(() => {
                view.focus();
                try {
                  document.execCommand("paste");
                } catch {
                  // ignore
                }
              });
          },
        },
        {
          id: "cm-select-all",
          label: "모두 선택",
          shortcut: "Ctrl+A",
          icon: "select_all",
          onSelect: () => {
            cmSelectAll(view);
            view.focus();
          },
        },
        { type: "separator" },
        {
          id: "cm-undo",
          label: "실행 취소",
          shortcut: "Ctrl+Z",
          icon: "arrow_undo",
          disabled: useEditorStore.getState().undoStack.length === 0,
          onSelect: () => {
            useEditorStore.getState().undo();
            view.focus();
          },
        },
        {
          id: "cm-redo",
          label: "다시 실행",
          shortcut: "Ctrl+Y",
          icon: "arrow_redo",
          disabled: useEditorStore.getState().redoStack.length === 0,
          onSelect: () => {
            useEditorStore.getState().redo();
            view.focus();
          },
        },
        {
          id: "cm-comment",
          label: "줄 주석 추가/해제",
          shortcut: "Ctrl+/",
          icon: "page_code",
          onSelect: () => {
            toggleComment(view);
            view.focus();
          },
        },
        { type: "separator" },
        {
          id: "cm-find",
          label: "찾기 / 바꾸기",
          shortcut: "Ctrl+F / H",
          icon: "find",
          onSelect: () => {
            view.focus();
            openSearchPanel(view);
          },
        },
        {
          id: "cm-goto",
          label: "줄 번호로 이동...",
          shortcut: "Ctrl+G",
          icon: "bullet_go",
          onSelect: () => os.openPalette("line"),
        },
        {
          id: "cm-inspect-line",
          label: `현재 줄 속성에서 편집 (L${curLineNum})`,
          icon: "wrench",
          onSelect: () => {
            es.setCursorLine(curLineNum);
            useLayoutStore.getState().ensurePaneVisible("inspector");
            window.setTimeout(() => os.requestFocus("inspector"), 20);
          },
        },
        {
          id: "cm-tab-mode",
          label: "Tab 키 포커스 이동 모드",
          shortcut: "Ctrl+M",
          checked: tabFocusModeRef.current,
          onSelect: () => {
            const next = !tabFocusModeRef.current;
            tabFocusModeRef.current = next;
            setTabFocusMode(next);
            setStatus(next ? "Tab 키 모드: 포커스 이동 (Ctrl+M 해제)" : "Tab 키 모드: 들여쓰기 (Ctrl+M 전환)");
          },
        },
        { type: "separator" },
        {
          id: "cm-save",
          label: "현재 스크립트 저장",
          shortcut: "Ctrl+S",
          icon: "disk",
          onSelect: () => void es.saveActiveFile(),
        },
      ],
    });
  };

  const dropTitle = pendingDrop
    ? `${pendingDrop.afterLine === null ? "파일 위쪽에" : `L${pendingDrop.afterLine} 아래에`} '${pendingDrop.assetName}' 삽입`
    : "";

  return (
    <div
      ref={wrapperRef}
      tabIndex={-1}
      onDragOver={handleDragOver}
      onDragLeave={(e) => {
        if (!wrapperRef.current?.contains(e.relatedTarget as Node)) setDragInfo(null);
      }}
      onDrop={handleDrop}
      onContextMenu={openCodeContextMenu}
      className="relative h-full w-full min-h-0 min-w-0 flex flex-col bg-[var(--ui-surface)] p-0.5 outline-none overflow-hidden"
    >
      {encodingWarning && (
        <div
          role="alert"
          className="px-2 py-1 mb-0.5 border border-[var(--ui-warning)] bg-[var(--ui-status-warn-bg)] text-[var(--ui-status-warn-fg)] text-[10.5px] font-semibold flex items-center gap-1.5 shrink-0"
        >
          <SilkIcon name="error" size={12} />
          <span>{encodingWarning}</span>
        </div>
      )}

      {tabFocusMode && (
        <div className="px-2 py-0.5 ui-tip text-[10px] font-bold flex items-center justify-between shrink-0">
          <span>Tab 키 모드: 포커스 이동 (Ctrl+M 해제)</span>
        </div>
      )}

      {dragInfo && (
        <div className="absolute top-1 left-2 right-2 z-20 pointer-events-none px-2 py-0.5 ui-tip text-[10px] font-bold flex items-center gap-1 shadow-sm">
          <SilkIcon name="bullet_go" size={12} />
          {dragInfo.afterLine === null
            ? "이 줄에는 장면 코드를 넣을 수 없습니다"
            : `L${dragInfo.afterLine} 아래에 삽입 — 놓으면 추천 코드 메뉴가 열립니다`}
        </div>
      )}

      <div ref={containerRef} className="win98-inset flex-1 min-h-0 overflow-hidden" />

      {/* Smart Asset Drop Recommendation APG Menu */}
      {pendingDrop &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={dropMenuRef}
            role="menu"
            aria-label={dropTitle}
            onKeyDown={onDropMenuKeyDown}
            style={{ left: pendingDrop.x, top: pendingDrop.y, maxHeight: "340px" }}
            className="ui-menu fixed z-[100] w-[324px] flex flex-col overflow-hidden"
          >
            <div className="px-2.5 py-1.5 border-b border-[var(--ui-border)] flex items-center justify-between gap-2 text-[10.5px] font-bold [background:var(--ui-subbar-bg)] text-[var(--ui-subbar-text)] shrink-0">
              <span className="inline-flex items-center gap-1 truncate">
                <SilkIcon name="wand" size={12} />
                <span className="truncate">{dropTitle}</span>
              </span>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => {
                  setPendingDrop(null);
                  viewRef.current?.focus();
                }}
                className="win98-plain-btn px-1 text-[12px] leading-none"
              >
                ×
              </button>
            </div>
            <div className="p-1 space-y-0.5 overflow-y-auto flex-1 min-h-0">
              {pendingDrop.suggestions.map((sug, idx) => (
                <button
                  key={sug.title}
                  type="button"
                  role="menuitem"
                  tabIndex={idx === activeDropIdx ? 0 : -1}
                  onMouseEnter={() => setActiveDropIdx(idx)}
                  onClick={() => applyDropSuggestion(sug)}
                  className={`ui-menu-item w-full text-left px-2 py-1.5 flex flex-col gap-0.5 rounded-sm ${
                    idx === activeDropIdx ? "is-active" : ""
                  }`}
                >
                  <div className="text-[10.5px] font-bold flex items-center justify-between gap-2 w-full">
                    <span className="truncate">
                      {idx + 1}. {sug.title}
                    </span>
                    <span className="text-[9px] font-normal opacity-80 shrink-0">{sug.desc}</span>
                  </div>
                  <pre className="!bg-transparent !text-inherit !shadow-none !p-0 !m-0 text-[9.5px] font-mono opacity-90 whitespace-nowrap overflow-hidden text-ellipsis w-full">
                    {sug.code.trim()}
                  </pre>
                </button>
              ))}
            </div>
            <div className="px-2 py-1 border-t border-[var(--ui-border)] text-[9.5px] ui-muted text-right shrink-0">
              ↑↓ / 1–5 선택 · Enter 삽입 · Esc 취소
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
