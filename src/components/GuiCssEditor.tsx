import { useEffect, useRef } from "react";
import { autocompletion } from "@codemirror/autocomplete";
import { defaultKeymap, indentWithTab, selectAll } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { guiCssCompletionSource, guiCssLanguage } from "../lib/guiCssLanguage";
import { getThemeMeta } from "../lib/themes";
import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import type { CssDiagnostic } from "../lib/types";
import { SilkIcon } from "./SilkIcon";

const lightCssHighlight = HighlightStyle.define([
  { tag: tags.comment, color: "#008000", fontStyle: "italic" },
  { tag: tags.keyword, color: "#0055aa", fontWeight: "700" },
  { tag: tags.propertyName, color: "#7a3e9d" },
  { tag: tags.variableName, color: "#0e7490" },
  { tag: tags.atom, color: "#b45309", fontWeight: "600" },
  { tag: tags.string, color: "#a31515" },
  { tag: tags.number, color: "#047857" },
]);

const darkCssHighlight = HighlightStyle.define([
  { tag: tags.comment, color: "#7ee787", fontStyle: "italic" },
  { tag: tags.keyword, color: "#67c8ff", fontWeight: "700" },
  { tag: tags.propertyName, color: "#d8b4fe" },
  { tag: tags.variableName, color: "#5eead4" },
  { tag: tags.atom, color: "#fde047", fontWeight: "600" },
  { tag: tags.string, color: "#fdba74" },
  { tag: tags.number, color: "#86efac" },
]);

function makeCssEditorTheme(isDark: boolean) {
  return EditorView.theme(
    {
      "&": {
        backgroundColor: "var(--ui-code-bg)",
        color: "var(--ui-code-text)",
        height: "100%",
        fontSize: "12px",
      },
      ".cm-scroller": { fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace', lineHeight: "1.48" },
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

interface GuiCssEditorProps {
  value: string;
  onChange: (next: string) => void;
  diagnostics: CssDiagnostic[];
  focusSelector?: { selector: string; token: number } | null;
  onFormat?: () => void;
  readOnly?: boolean;
}

const SNIPPETS: { label: string; selector: string; snippet: string }[] = [
  { label: "글래스 패턴", selector: ".textbox", snippet: "  --renpy-pattern: glass;\n" },
  { label: "스캔라인", selector: ".textbox", snippet: "  --renpy-pattern: scanlines;\n" },
  { label: "네온 글로우", selector: ".textbox", snippet: "  box-shadow: 0px 0px 18px #00f0ff77;\n" },
  { label: "텍스트 외곽선", selector: ".dialogue", snippet: "  text-shadow: 1px 2px 3px #000000dd;\n" },
];

export function GuiCssEditor({
  value,
  onChange,
  diagnostics,
  focusSelector,
  onFormat,
  readOnly = false,
}: GuiCssEditorProps) {
  const uiTheme = useEditorStore((s) => s.uiTheme);
  const isDark = getThemeMeta(uiTheme).isDark;

  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompRef = useRef(new Compartment());
  const readOnlyCompRef = useRef(new Compartment());
  const syncingRef = useRef(false);
  const tabFocusModeRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!hostRef.current) return;
    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        indentUnit.of("  "),
        guiCssLanguage,
        autocompletion({ override: [guiCssCompletionSource] }),
        themeCompRef.current.of([
          makeCssEditorTheme(isDark),
          syntaxHighlighting(isDark ? darkCssHighlight : lightCssHighlight),
        ]),
        readOnlyCompRef.current.of(EditorState.readOnly.of(readOnly)),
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
              tabFocusModeRef.current = !tabFocusModeRef.current;
              useEditorStore.getState().setStatus(
                tabFocusModeRef.current ? "Tab 키로 다음 영역 이동 모드" : "Tab 키로 들여쓰기 모드",
              );
              return true;
            },
          },
          {
            key: "Tab",
            run: (view) => (tabFocusModeRef.current ? false : indentWithTab.run!(view)),
            shift: (view) => (tabFocusModeRef.current ? false : indentWithTab.shift!(view)),
          },
          ...searchKeymap.filter((b) => b.key !== "Mod-g" && b.key !== "Mod-Shift-l"),
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of((u) => {
          if (syncingRef.current) return;
          if (u.docChanged) {
            onChangeRef.current(u.state.doc.toString());
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompRef.current.reconfigure([
        makeCssEditorTheme(isDark),
        syntaxHighlighting(isDark ? darkCssHighlight : lightCssHighlight),
      ]),
    });
  }, [isDark]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompRef.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  // Synchronize external updates (visual sliders / presets) without disrupting active cursor unnecessarily.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const cur = view.state.doc.toString();
    if (cur === value) return;
    const prevSel = view.state.selection.main;
    const clamp = (p: number) => Math.max(0, Math.min(p, value.length));
    syncingRef.current = true;
    view.dispatch({
      changes: { from: 0, to: cur.length, insert: value },
      selection: { anchor: clamp(prevSel.anchor), head: clamp(prevSel.head) },
    });
    syncingRef.current = false;
  }, [value]);

  // Scroll to matching selector when user clicks a component on the 16:9 stage.
  useEffect(() => {
    if (!focusSelector || !viewRef.current) return;
    const view = viewRef.current;
    const doc = view.state.doc.toString();
    const idx = doc.indexOf(focusSelector.selector);
    if (idx < 0) return;
    view.dispatch({
      selection: { anchor: idx, head: idx + focusSelector.selector.length },
      effects: EditorView.scrollIntoView(idx, { y: "center" }),
    });
  }, [focusSelector]);

  const insertSnippet = (selector: string, snippet: string) => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    const doc = view.state.doc.toString();
    const selIdx = doc.indexOf(selector);
    if (selIdx >= 0) {
      const braceClose = doc.indexOf("}", selIdx);
      if (braceClose > selIdx) {
        view.dispatch({
          changes: { from: braceClose, to: braceClose, insert: snippet },
          selection: { anchor: braceClose + snippet.length },
        });
        view.focus();
        return;
      }
    }
    const pos = view.state.selection.main.head;
    view.dispatch({
      changes: { from: pos, to: pos, insert: `\n${selector} {\n${snippet}}\n` },
    });
    view.focus();
  };

  const copyCss = () => {
    void navigator.clipboard?.writeText(value).catch(() => {});
  };

  const openEditMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    // 찾기 입력란은 앱 공통 입력 메뉴를 사용
    if ((e.target as HTMLElement).closest(".cm-search")) return;
    const view = viewRef.current;
    if (!view) return;
    e.preventDefault();
    e.stopPropagation();
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    const prev = view.state.selection.main;
    if (pos !== null && (pos < prev.from || pos > prev.to)) view.dispatch({ selection: { anchor: pos } });
    const sel = view.state.selection.main;
    const selectedText = view.state.sliceDoc(sel.from, sel.to);
    const copy = () => void navigator.clipboard?.writeText(selectedText).catch(() => {});
    useUiOverlayStore.getState().openContextMenu({
      x: e.clientX,
      y: e.clientY,
      label: "GUI CSS 편집 메뉴",
      items: [
        {
          id: "gui-css-cut",
          label: "잘라내기",
          shortcut: "Ctrl+X",
          icon: "content_cut",
          disabled: sel.empty || readOnly,
          onSelect: () => {
            copy();
            view.dispatch(view.state.replaceSelection(""));
            view.focus();
          },
        },
        {
          id: "gui-css-copy",
          label: "복사",
          shortcut: "Ctrl+C",
          icon: "page_copy",
          disabled: sel.empty,
          onSelect: () => {
            copy();
            view.focus();
          },
        },
        {
          id: "gui-css-paste",
          label: "붙여넣기",
          shortcut: "Ctrl+V",
          icon: "content_paste",
          disabled: readOnly,
          onSelect: () => {
            void navigator.clipboard
              ?.readText()
              .then((text) => {
                if (text) view.dispatch(view.state.replaceSelection(text));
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
          id: "gui-css-select-all",
          label: "모두 선택",
          shortcut: "Ctrl+A",
          icon: "select_all",
          onSelect: () => {
            selectAll(view);
            view.focus();
          },
        },
      ],
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 flex flex-wrap items-center gap-1 px-2 py-1.5 border-b border-[var(--ui-border)] [background:var(--ui-subbar-bg)]">
        {!readOnly && onFormat && (
          <button
            type="button"
            className="win98-btn-compact !min-h-[22px] !px-1.5 text-[10.5px]"
            onClick={onFormat}
            title="비주얼 스펙 기준으로 CSS를 깔끔하게 정리합니다"
          >
            <SilkIcon name="wand" size={11} />
            <span>정리</span>
          </button>
        )}
        <button
          type="button"
          className="win98-btn-compact !min-h-[22px] !px-1.5 text-[10.5px]"
          onClick={copyCss}
          title="CSS 코드 복사"
        >
          <SilkIcon name="page_copy" size={11} />
          <span>복사</span>
        </button>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-1 ml-auto">
            {SNIPPETS.map((sn) => (
              <button
                key={sn.label}
                type="button"
                className="win98-plain-btn px-1.5 py-0.5 text-[9.5px] border border-[var(--ui-border)] rounded bg-[var(--ui-surface)] hover:bg-[var(--ui-hover-bg)]"
                onClick={() => insertSnippet(sn.selector, sn.snippet)}
                title={`${sn.selector}에 ${sn.label} 추가`}
              >
                + {sn.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div ref={hostRef} className="flex-1 min-h-0 overflow-hidden" onContextMenu={openEditMenu} />

      {diagnostics.length > 0 && (
        <div className="shrink-0 max-h-[96px] overflow-y-auto border-t border-[var(--ui-border)] bg-[var(--ui-well-bg)] px-2 py-1 space-y-1 text-[10.5px]">
          {diagnostics.map((d, i) => (
            <div key={`${d.line}-${i}`} className="flex items-start gap-1.5">
              <SilkIcon name={d.severity === "warning" ? "error" : "information"} size={12} className="mt-0.5 shrink-0" />
              <span className="leading-snug">
                <strong className="font-mono">L{d.line}</strong>{" "}
                {d.property ? <code className="text-[var(--ui-accent)]">{d.property}</code> : null}{" "}
                {d.message}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
