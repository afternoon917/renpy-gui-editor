import { useEffect, useRef } from "react";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEditorStore } from "../store/editorStore";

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
    if (stream.match(/\b(?:label|jump|call|return|menu|scene|show|hide|at|with|play|stop|queue|music|sound|voice|fadein|fadeout|loop|noloop|define|default|image|init|python|if|elif|else|while|for|in|and|or|not|pass|screen|transform|style|use|window|pause)\b/)) {
      return "keyword";
    }
    if (stream.match(/\b(?:Character|True|False|None|fade|dissolve|vpunch|hpunch|left|center|right|truecenter)\b/)) {
      return "atom";
    }
    if (stream.match(/^\$/)) {
      return "operator";
    }
    if (stream.match(/\b\d+(?:\.\d+)?\b/)) {
      return "number";
    }
    if (stream.match(/[A-Za-z_][A-Za-z0-9_]*/)) {
      return "variableName";
    }
    stream.next();
    return null;
  },
});

const studioHighlight = HighlightStyle.define([
  { tag: tags.comment, color: "#64748b", fontStyle: "italic" },
  { tag: tags.string, color: "#fcd34d" },
  { tag: tags.keyword, color: "#c084fc", fontWeight: "600" },
  { tag: tags.atom, color: "#22d3ee" },
  { tag: tags.number, color: "#f9a8d4" },
  { tag: tags.operator, color: "#34d399" },
  { tag: tags.variableName, color: "#e2e8f0" },
]);

const studioTheme = EditorView.theme(
  {
    "&": { backgroundColor: "#0c1018", color: "#e2e8f0", height: "100%" },
    ".cm-gutters": { backgroundColor: "#0a0e16", color: "#475569", borderRight: "1px solid #1e293b" },
    ".cm-activeLine": { backgroundColor: "#1e293b55" },
    ".cm-activeLineGutter": { backgroundColor: "#1e293b88", color: "#cbd5e1" },
    ".cm-cursor": { borderLeftColor: "#38bdf8" },
    ".cm-selectionBackground, ::selection": { backgroundColor: "#4f46e555 !important" },
    ".cm-tooltip-autocomplete": { backgroundColor: "#111827", border: "1px solid #334155", color: "#e2e8f0" },
  },
  { dark: true },
);

export function CodeEditor() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const syncingRef = useRef(false);

  const content = useEditorStore((s) => s.content);
  const jumpRequest = useEditorStore((s) => s.jumpRequest);
  const setContentFromEditor = useEditorStore((s) => s.setContentFromEditor);
  const setCursorLine = useEditorStore((s) => s.setCursorLine);

  useEffect(() => {
    if (!containerRef.current) return;

    const completionSource = (ctx: CompletionContext) => {
      const word = ctx.matchBefore(/[\w가-힣]+/);
      if (!word && !ctx.explicit) return null;
      const idx = useEditorStore.getState().projectIndex;
      const options = [
        ...["label", "scene", "show", "hide", "menu:", "jump", "call", "return", "play music", "play sound", "stop music", "define", "default", "with dissolve", "with fade", "with vpunch"].map((w) => ({
          label: w,
          type: "keyword",
        })),
        ...(idx?.characters ?? []).map((c) => ({
          label: c.var_name,
          detail: c.display_name,
          type: "variable",
        })),
        ...(idx?.images ?? []).map((img) => ({
          label: img.spec,
          detail: "image",
          type: "constant",
        })),
        ...(idx?.scripts ?? []).flatMap((s) =>
          s.labels.map((l) => ({
            label: l.name,
            detail: s.rel_path,
            type: "class",
          })),
        ),
      ];
      return {
        from: word ? word.from : ctx.pos,
        options,
      };
    };

    const state = EditorState.create({
      doc: useEditorStore.getState().content,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        renpyLanguage,
        syntaxHighlighting(studioHighlight),
        studioTheme,
        autocompletion({ override: [completionSource] }),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (syncingRef.current) return;
          if (update.docChanged) {
            setContentFromEditor(update.state.doc.toString());
          }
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

  // Sync external edits (Inspector / Quick Insert / Open File) into CodeMirror
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === content) return;
    syncingRef.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: content },
    });
    syncingRef.current = false;
  }, [content]);

  // Handle jump requests from ScenarioBlockList, AssetSidebar, Flowchart, RunConsole, or LearningHub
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

  return (
    <div className="h-full w-full min-h-0 flex flex-col bg-[#0c1018]">
      <div className="px-2.5 py-1 border-b border-studio-border text-[10px] text-studio-muted flex items-center justify-between bg-studio-bg/60 shrink-0">
        <span>.rpy 코드 에디터 (한글 IME · 자동완성 지원)</span>
        <span className="font-mono">Ctrl+Space 자동완성</span>
      </div>
      <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden" />
    </div>
  );
}
