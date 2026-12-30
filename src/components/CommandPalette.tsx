import { useEffect, useMemo, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing, useFocusTrap } from "../lib/a11y";
import * as api from "../lib/api";
import { buildCommandRegistry, parsePaletteQuery, scoreMatch } from "../lib/commands";
import { useModalHandoff } from "../lib/useModalHandoff";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";

interface PaletteEntry {
  id: string;
  category: string;
  label: string;
  detail?: string;
  shortcut?: string;
  icon: SilkIconName;
  score: number;
  onSelect: () => void;
}

export function CommandPalette() {
  const paletteMode = useUiOverlayStore((s) => s.paletteMode);
  const closePalette = useUiOverlayStore((s) => s.closePalette);
  const requestFocus = useUiOverlayStore((s) => s.requestFocus);
  const announce = useUiOverlayStore((s) => s.announce);
  const openPalette = useUiOverlayStore((s) => s.openPalette);

  const editor = useEditorStore();
  const layout = useLayoutStore();

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const restoreFocusRef = useRef(true);

  const open = paletteMode !== null;
  const handoff = useModalHandoff(open);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = true;
    setQuery(paletteMode === "commands" ? ">" : paletteMode === "line" ? ":" : "");
    setActiveIdx(0);
  }, [open, paletteMode]);

  useFocusTrap(dialogRef, open, {
    initialFocusRef: inputRef,
    restoreFocus: restoreFocusRef,
    onEscape: () => {
      restoreFocusRef.current = true;
      closePalette();
    },
  });

  const parsed = useMemo(
    () => parsePaletteQuery(query, "files"),
    [query],
  );

  const lines = useMemo(() => editor.content.split(/\r?\n/), [editor.content]);

  const entries = useMemo<PaletteEntry[]>(() => {
    if (!open) return [];

    if (parsed.mode === "line") {
      const num = parseInt(parsed.term, 10);
      const total = Math.max(1, lines.length);
      if (Number.isFinite(num)) {
        const clamped = Math.max(1, Math.min(total, num));
        const preview = (lines[clamped - 1] ?? "").trim() || "(빈 줄)";
        return [
          {
            id: `line-${clamped}`,
            category: "줄 이동",
            label: `${clamped}번 줄로 이동`,
            detail: preview,
            shortcut: `1–${total}`,
            icon: "bullet_go",
            score: 1000,
            onSelect: () => {
              editor.setWorkspace("editor");
              editor.setCursorLine(clamped);
              if (editor.activeFile) editor.emitJumpArrival(editor.activeFile, clamped);
              requestFocus("code");
              announce(`${clamped}번 줄로 이동했습니다`);
            },
          },
        ];
      }
      const cur = Math.max(1, Math.min(total, editor.cursorLine));
      return [
        {
          id: "line-hint",
          category: "줄 이동",
          label: `1–${total} 사이의 줄 번호를 입력하세요`,
          detail: `현재: L${cur} — ${(lines[cur - 1] ?? "").trim() || "(빈 줄)"}`,
          icon: "bullet_go",
          score: 1,
          onSelect: () => {
            editor.setWorkspace("editor");
            editor.setCursorLine(cur);
            if (editor.activeFile) editor.emitJumpArrival(editor.activeFile, cur);
            requestFocus("code");
          },
        },
      ];
    }

    if (parsed.mode === "commands") {
      const activePane = useUiOverlayStore.getState().activePane;
      const cmds = buildCommandRegistry({
        hasProject: Boolean(editor.projectIndex),
        hasActiveFile: Boolean(editor.activeFile),
        running: editor.running,
        customPresets: layout.customPresets,
        activePane,
        activeWorkspace: editor.activeWorkspace,
        saveActiveFile: () => void editor.saveWorkspace(),
        newProject: () => editor.setNewProjectOpen(true),
        openProjectHub: () => editor.setProjectHubOpen(true),
        openProjectSettings: () => editor.openExportModal("metadata"),
        openExportGame: () => editor.openExportModal(),
        openExportZip: () => editor.openExportModal("zip"),
        newScriptFile: () => editor.triggerSidebarAction("new-script"),
        newTranslationFile: () => editor.triggerSidebarAction("new-translation"),
        importImages: () => editor.triggerSidebarAction("import-image"),
        importAudio: () => editor.triggerSidebarAction("import-audio"),
        openFolder: () => {
          if (!editor.runtimeCaps.can_pick_directory) {
            editor.setProjectHubOpen(true);
            return;
          }
          void api.pickProjectFolder().then((p) => {
            if (p) void editor.openProjectPath(p);
          });
        },
        openSample: () => void editor.openSample(),
        undo: editor.undo,
        redo: editor.redo,
        runGame: () => void editor.runGame(),
        stopGame: () => void editor.stopGame(),
        lintGame: () => void editor.lintGame(),
        toggleRustAccel: () => void editor.toggleRustAccel(),
        setWorkspace: editor.setWorkspace,
        setEditorMode: (m) => {
          editor.setWorkspace("editor");
          layout.setEditorLayoutMode(m);
        },
        togglePane: layout.togglePane,
        toggleMaximizeActive: () => {
          if (useEditorStore.getState().activeWorkspace === "gui") {
            layout.toggleMaximizeAssetPane(useUiOverlayStore.getState().activeAssetPane);
          } else {
            layout.toggleMaximizePane(activePane);
          }
        },
        applyPreset: layout.applyPreset,
        resetLayout: layout.resetLayout,
        scaleUp: () => layout.stepUiScale(0.1),
        scaleDown: () => layout.stepUiScale(-0.1),
        scaleReset: layout.resetUiScale,
        findInCode: () => {
          editor.setWorkspace("editor");
          layout.ensurePaneVisible("code");
          window.setTimeout(() => requestFocus("code-search"), 20);
        },
        replaceInCode: () => {
          editor.setWorkspace("editor");
          layout.ensurePaneVisible("code");
          window.setTimeout(() => requestFocus("code-search"), 20);
        },
        openGoToLine: () => openPalette("line"),
        openSettings: editor.openSettings,
        toggleLightDark: editor.toggleLightDark,
        setUiTheme: editor.setUiTheme,
      });

      return cmds
        .map((c) => {
          const s = Math.max(
            scoreMatch(parsed.term, c.label),
            scoreMatch(parsed.term, `${c.category} ${c.label}`),
            c.keywords ? scoreMatch(parsed.term, c.keywords) - 20 : -1,
          );
          return {
            id: c.id,
            category: c.category,
            label: c.label,
            shortcut: c.shortcut,
            icon: c.icon,
            score: s,
            onSelect: () => {
              c.run();
              if (c.id !== "code.goto") {
                announce(`실행됨: ${c.label}`);
              }
            },
          };
        })
        .filter((e) => e.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 60);
    }

    // Quick Open: files + labels + characters
    const out: PaletteEntry[] = [];
    const idx = editor.projectIndex;
    for (const sc of idx?.scripts ?? []) {
      const s = scoreMatch(parsed.term, sc.rel_path);
      if (s > 0) {
        out.push({
          id: `file:${sc.rel_path}`,
          category: sc.rel_path.startsWith("tl/") ? "번역" : "파일",
          label: sc.rel_path,
          detail: sc.labels.length > 0 ? `라벨 ${sc.labels.length}개` : undefined,
          icon: "page_white_code",
          score: sc.rel_path.startsWith("tl/") ? s - 120 : s + 30,
          onSelect: () => {
            void editor.openFile(sc.rel_path);
            requestFocus("code");
            announce(`파일 열림: ${sc.rel_path}`);
          },
        });
      }
      if (!sc.rel_path.startsWith("tl/")) {
        for (const lbl of sc.labels) {
          const ls = Math.max(
            scoreMatch(parsed.term, lbl.name),
            scoreMatch(parsed.term, `${sc.rel_path} ${lbl.name}`) - 20,
          );
          if (ls > 0) {
            out.push({
              id: `lbl:${sc.rel_path}:${lbl.name}:${lbl.line}`,
              category: "라벨",
              label: `label ${lbl.name}`,
              detail: `${sc.rel_path} · L${lbl.line}`,
              icon: "flag_purple",
              score: ls + 10,
              onSelect: () => {
                void editor.openFile(sc.rel_path, lbl.line, false, { arrival: true });
                requestFocus("code");
                announce(`라벨 ${lbl.name} (L${lbl.line}) 이동`);
              },
            });
          }
        }
      }
    }
    for (const ch of idx?.characters ?? []) {
      const cs = Math.max(
        scoreMatch(parsed.term, ch.display_name),
        scoreMatch(parsed.term, ch.var_name),
      );
      if (cs > 0) {
        out.push({
          id: `char:${ch.file}:${ch.var_name}:${ch.line}`,
          category: "캐릭터",
          label: `${ch.display_name} (${ch.var_name})`,
          detail: `${ch.file} · L${ch.line}`,
          icon: "user",
          score: cs,
          onSelect: () => {
            void editor.openFile(ch.file, ch.line);
            requestFocus("code");
            announce(`캐릭터 ${ch.display_name} 정의로 이동`);
          },
        });
      }
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 50);
  }, [open, parsed, lines, editor, layout, requestFocus, announce, openPalette]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector(`[data-palette-idx="${activeIdx}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [activeIdx, open]);

  if (!open) return null;

  const activeEntry = entries[activeIdx];
  const executeEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    const keepOpen = entry.id === "code.goto";
    if (!keepOpen) {
      restoreFocusRef.current = false;
      closePalette();
    }
    entry.onSelect();
  };

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e)) return;
    const next = computeRovingIndex(activeIdx, entries.length, e.key, { orientation: "vertical", wrap: true });
    if (next !== null) {
      e.preventDefault();
      setActiveIdx(next);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      executeEntry(activeEntry);
    }
  };

  const modeHint =
    parsed.mode === "commands"
      ? "명령 검색 (접두사 > 제거 시 파일·라벨 검색)"
      : parsed.mode === "line"
        ? "줄 번호 이동 (:줄번호)"
        : "빠른 파일·라벨 이동 (> 명령 · : 줄 이동)";

  return (
    <div
      data-handoff={handoff ? "1" : undefined}
      data-modal-kind="palette"
      className="studio-modal-backdrop z-[90] bg-black/35 flex items-start justify-center pt-[calc(10dvh/var(--ui-css-zoom,1))] px-4"
      onClick={closePalette}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={modeHint}
        onClick={(e) => e.stopPropagation()}
        className="ui-palette w-full max-w-[580px] flex flex-col overflow-hidden"
      >
        <div className="p-2 border-b border-[var(--ui-border)] flex items-center gap-2">
          <SilkIcon name="find" size={14} />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmd-palette-listbox"
            aria-activedescendant={activeEntry ? `palette-opt-${activeEntry.id}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="> 명령 검색 · 파일/라벨 입력 · :줄번호"
            className="flex-1 min-w-0 h-[28px] px-2 text-[12px]"
          />
          <kbd className="ui-kbd px-1.5 py-0.5 text-[9.5px] font-mono shrink-0">Esc</kbd>
        </div>

        <div
          id="cmd-palette-listbox"
          ref={listRef}
          role="listbox"
          aria-label="검색 결과"
          className="max-h-[340px] overflow-y-auto p-1 space-y-0.5"
        >
          {entries.length === 0 ? (
            <div className="py-6 text-center text-[11px] ui-muted">일치하는 항목이 없습니다.</div>
          ) : (
            entries.map((entry, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={entry.id}
                  id={`palette-opt-${entry.id}`}
                  data-palette-idx={idx}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => executeEntry(entry)}
                  className={`ui-menu-item w-full text-left flex items-center gap-2 px-2 py-1.5 text-[11.5px] rounded-sm ${
                    selected ? "is-active" : ""
                  }`}
                >
                  <SilkIcon name={entry.icon} size={14} />
                  <span className="px-1 py-0 text-[9.5px] ui-badge shrink-0 opacity-90 text-[var(--ui-text)]">
                    {entry.category}
                  </span>
                  <span className="truncate font-medium flex-1">{entry.label}</span>
                  {entry.detail && <span className="text-[10px] font-mono opacity-75 truncate max-w-[180px]">{entry.detail}</span>}
                  {entry.shortcut && <kbd className="ui-menu-kbd font-mono text-[9.5px] shrink-0">{entry.shortcut}</kbd>}
                </button>
              );
            })
          )}
        </div>

        <div className="px-2.5 py-1 border-t border-[var(--ui-border)] text-[10px] ui-muted flex items-center justify-between gap-2">
          <span>{modeHint}</span>
          <span className="font-mono shrink-0">↑↓ 이동 · Enter 실행</span>
        </div>
      </div>
    </div>
  );
}
