import { useEffect } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { DockRenderer } from "./components/dock/DockRenderer";
import { FlowGraphView } from "./components/FlowGraphView";
import { ImageLightboxModal } from "./components/ImageLightboxModal";
import { LearningHub } from "./components/LearningHub";
import { StatusBar } from "./components/RunConsole";
import { SettingsModal } from "./components/SettingsModal";
import { Toolbar } from "./components/Toolbar";
import { ContextMenu } from "./components/ui/ContextMenu";
import { cyclePaneRegion, installFocusModalityTracker, isImeComposing, isTextInputElement } from "./lib/a11y";
import * as api from "./lib/api";
import { applyUiScale, formatScalePct, UI_SCALE_KEY_STEP, UI_SCALE_WHEEL_STEP } from "./lib/uiScale";
import { useEditorStore } from "./store/editorStore";
import { useLayoutStore } from "./store/layoutStore";
import { useUiOverlayStore } from "./store/uiOverlayStore";

export function App() {
  const {
    init,
    projectIndex,
    activeFile,
    dirty,
    activeWorkspace,
    saveActiveFile,
    openProjectPath,
    undo,
    redo,
    setWorkspace,
    openSettings,
    runGame,
    lintGame,
    stopGame,
    setAutoPlaying,
    setStatus,
  } = useEditorStore();

  const announcement = useUiOverlayStore((s) => s.announcement);
  const openPalette = useUiOverlayStore((s) => s.openPalette);

  useEffect(() => {
    void init();
    void applyUiScale(useLayoutStore.getState().uiScale);
    return installFocusModalityTracker();
  }, [init]);

  // Keep native OS title bar synchronized
  useEffect(() => {
    const proj = projectIndex?.name ?? "프로젝트 없음";
    const filePart = activeFile ? ` [${activeFile}${dirty ? "*" : ""}]` : "";
    document.title = `Ren'Py Studio — ${proj}${filePart}`;
  }, [projectIndex?.name, activeFile, dirty]);

  // Global Ctrl + Mouse Wheel UI Scale (yields to React Flow canvas zoom)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if ((e.target as HTMLElement | null)?.closest(".react-flow")) return;
      e.preventDefault();
      const ls = useLayoutStore.getState();
      const delta = e.deltaY < 0 ? UI_SCALE_WHEEL_STEP : -UI_SCALE_WHEEL_STEP;
      ls.stepUiScale(delta);
      setStatus(`UI 배율: ${formatScalePct(useLayoutStore.getState().uiScale)}`);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [setStatus]);

  // Unified Windows-standard global keyboard accelerator router
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;

      const es = useEditorStore.getState();
      const os = useUiOverlayStore.getState();
      const ls = useLayoutStore.getState();
      const modalOpen = Boolean(es.settingsOpen || es.lightboxImage || os.paletteMode);
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      // Pane cycling (WinUI F6 / Shift+F6)
      if (e.key === "F6" && !modalOpen && !os.contextMenu) {
        e.preventDefault();
        cyclePaneRegion(e.shiftKey ? -1 : 1);
        return;
      }

      // Run / Stop (F5 / Shift+F5)
      if (e.key === "F5") {
        e.preventDefault();
        if (e.shiftKey) {
          if (es.running) void stopGame();
        } else if (es.projectIndex && !es.running) {
          void runGame();
        }
        return;
      }

      // Escape restores maximized pane or stops auto-preview when no overlay handles it
      if (e.key === "Escape" && !modalOpen && !os.contextMenu) {
        if (ls.maximizedPane) {
          e.preventDefault();
          ls.setMaximizedPane(null);
          return;
        }
        if (es.autoPlaying) {
          e.preventDefault();
          setAutoPlaying(false);
          return;
        }
      }

      if (mod && !e.altKey) {
        // UI Scale: Ctrl+= / Ctrl++ / Ctrl+- / Ctrl+0
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          ls.stepUiScale(UI_SCALE_KEY_STEP);
          setStatus(`UI 배율: ${formatScalePct(useLayoutStore.getState().uiScale)}`);
          return;
        }
        if (e.key === "-" || e.key === "_") {
          e.preventDefault();
          ls.stepUiScale(-UI_SCALE_KEY_STEP);
          setStatus(`UI 배율: ${formatScalePct(useLayoutStore.getState().uiScale)}`);
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          ls.resetUiScale();
          setStatus("UI 배율: 100%");
          return;
        }
        if (e.shiftKey && key === "m") {
          e.preventDefault();
          ls.toggleMaximizePane(os.activePane);
          return;
        }
        if (key === "k" || (e.shiftKey && key === "p")) {
          e.preventDefault();
          openPalette("commands");
          return;
        }
        if (key === "p" && !e.shiftKey) {
          e.preventDefault();
          openPalette("files");
          return;
        }
        if (key === "g" && !e.shiftKey) {
          e.preventDefault();
          openPalette("line");
          return;
        }
        if (key === "s" && !e.shiftKey) {
          e.preventDefault();
          void saveActiveFile();
          return;
        }
        if (key === "o" && !e.shiftKey) {
          e.preventDefault();
          void api.pickProjectFolder().then((p) => {
            if (p) void openProjectPath(p);
          });
          return;
        }
        if (e.key === ",") {
          e.preventDefault();
          openSettings("theme");
          return;
        }
        if (key === "b" && !e.shiftKey) {
          e.preventDefault();
          ls.togglePane("sidebar");
          return;
        }
        if (key === "j" && !e.shiftKey) {
          e.preventDefault();
          ls.togglePane("console");
          return;
        }
        if (e.shiftKey && key === "l") {
          e.preventDefault();
          if (es.projectIndex && !es.running) void lintGame();
          return;
        }
        if (!e.shiftKey && key === "1") {
          e.preventDefault();
          setWorkspace("editor");
          return;
        }
        if (!e.shiftKey && key === "2") {
          e.preventDefault();
          setWorkspace("graph");
          return;
        }
        if (!e.shiftKey && key === "3") {
          e.preventDefault();
          setWorkspace("learn");
          return;
        }
        if ((key === "z" || key === "y") && !isTextInputElement(e.target)) {
          e.preventDefault();
          if (key === "y" || e.shiftKey) redo();
          else undo();
          return;
        }
      }

      if (mod && e.altKey) {
        if (key === "b") {
          e.preventDefault();
          ls.togglePane("inspector");
          return;
        }
        if (key === "p") {
          e.preventDefault();
          ls.togglePane("preview");
          return;
        }
      }

      if (e.altKey && !mod && !e.shiftKey && es.activeWorkspace === "editor") {
        if (key === "1") {
          e.preventDefault();
          ls.setEditorLayoutMode("split");
        } else if (key === "2") {
          e.preventDefault();
          ls.setEditorLayoutMode("blocks");
        } else if (key === "3") {
          e.preventDefault();
          ls.setEditorLayoutMode("code");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    saveActiveFile,
    openProjectPath,
    undo,
    redo,
    setWorkspace,
    openSettings,
    openPalette,
    runGame,
    lintGame,
    stopGame,
    setAutoPlaying,
    setStatus,
  ]);

  return (
    <div className="h-full w-full flex flex-col bg-[var(--ui-bg)] text-[var(--ui-text)] overflow-hidden">
      <Toolbar />

      <main className="flex-1 flex min-h-0 overflow-hidden bg-[var(--ui-bg)]">
        {activeWorkspace === "editor" && <DockRenderer />}
        {activeWorkspace === "graph" && <FlowGraphView />}
        {activeWorkspace === "learn" && <LearningHub />}
      </main>

      <StatusBar />

      <CommandPalette />
      <ContextMenu />
      <SettingsModal />
      <ImageLightboxModal />

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </div>
  );
}
