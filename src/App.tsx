import { useEffect, useRef, useState } from "react";
import { AssetSidebar } from "./components/AssetSidebar";
import { CodeEditor } from "./components/CodeEditor";
import { CommandPalette } from "./components/CommandPalette";
import { FlowGraphView } from "./components/FlowGraphView";
import { ImageLightboxModal } from "./components/ImageLightboxModal";
import { InspectorPanel } from "./components/InspectorPanel";
import { LearningHub } from "./components/LearningHub";
import { RunConsole } from "./components/RunConsole";
import { ScenarioBlockList } from "./components/ScenarioBlockList";
import { ScenePreview } from "./components/ScenePreview";
import { SceneTimeline } from "./components/SceneTimeline";
import { SettingsModal } from "./components/SettingsModal";
import { Toolbar } from "./components/Toolbar";
import { ContextMenu } from "./components/ui/ContextMenu";
import { SplitHandle } from "./components/ui/SplitHandle";
import { cyclePaneRegion, installFocusModalityTracker, isImeComposing, isTextInputElement } from "./lib/a11y";
import * as api from "./lib/api";
import { useEditorStore } from "./store/editorStore";
import { LAYOUT_BOUNDS, LAYOUT_DEFAULTS, useLayoutStore } from "./store/layoutStore";
import { useUiOverlayStore } from "./store/uiOverlayStore";

export function App() {
  const {
    init,
    projectIndex,
    activeFile,
    dirty,
    activeWorkspace,
    editorMode,
    saveActiveFile,
    openProjectPath,
    undo,
    redo,
    setWorkspace,
    setEditorMode,
    setConsoleOpen,
    openSettings,
    runGame,
    lintGame,
    stopGame,
    setAutoPlaying,
  } = useEditorStore();

  const {
    sidebarOpen,
    sidebarWidth,
    inspectorOpen,
    inspectorWidth,
    previewOpen,
    stageHeight,
    blocksRatio,
    toggleSidebar,
    setSidebarWidth,
    toggleInspector,
    setInspectorWidth,
    togglePreview,
    setStageHeight,
    setBlocksRatio,
  } = useLayoutStore();

  const announcement = useUiOverlayStore((s) => s.announcement);
  const openPalette = useUiOverlayStore((s) => s.openPalette);

  const editorSplitRef = useRef<HTMLDivElement | null>(null);
  const [splitPxWidth, setSplitPxWidth] = useState(900);

  useEffect(() => {
    void init();
    return installFocusModalityTracker();
  }, [init]);

  // Keep native OS title bar synchronized (replaces redundant fake title bar)
  useEffect(() => {
    const proj = projectIndex?.name ?? "프로젝트 없음";
    const filePart = activeFile ? ` [${activeFile}${dirty ? "*" : ""}]` : "";
    document.title = `Ren'Py Studio — ${proj}${filePart}`;
  }, [projectIndex?.name, activeFile, dirty]);

  // Measure center split width so percentage SplitHandle dragging tracks pointer 1:1
  useEffect(() => {
    const el = editorSplitRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setSplitPxWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeWorkspace, editorMode, sidebarOpen, inspectorOpen]);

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

      // Escape stops timeline auto-preview when no overlay handles it
      if (e.key === "Escape" && !modalOpen && !os.contextMenu && es.autoPlaying) {
        e.preventDefault();
        setAutoPlaying(false);
        return;
      }

      if (mod && !e.altKey) {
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
          ls.toggleSidebar();
          return;
        }
        if (key === "j" && !e.shiftKey) {
          e.preventDefault();
          setConsoleOpen(!es.consoleOpen);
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
        // Global Undo/Redo only outside CodeMirror & text inputs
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
          ls.toggleInspector();
          return;
        }
        if (key === "p") {
          e.preventDefault();
          ls.togglePreview();
          return;
        }
      }

      if (e.altKey && !mod && !e.shiftKey && es.activeWorkspace === "editor") {
        if (key === "1") {
          e.preventDefault();
          setEditorMode("split");
        } else if (key === "2") {
          e.preventDefault();
          setEditorMode("blocks");
        } else if (key === "3") {
          e.preventDefault();
          setEditorMode("code");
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
    setEditorMode,
    setConsoleOpen,
    openSettings,
    openPalette,
    runGame,
    lintGame,
    stopGame,
    setAutoPlaying,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--ui-bg)] text-[var(--ui-text)] overflow-hidden">
      <Toolbar />

      <main className="flex-1 flex min-h-0 overflow-hidden bg-[var(--ui-bg)]">
        {activeWorkspace === "editor" && (
          <>
            {sidebarOpen && (
              <>
                <AssetSidebar width={sidebarWidth} />
                <SplitHandle
                  orientation="vertical"
                  value={sidebarWidth}
                  min={LAYOUT_BOUNDS.sidebarWidth.min}
                  max={LAYOUT_BOUNDS.sidebarWidth.max}
                  defaultValue={LAYOUT_DEFAULTS.sidebarWidth}
                  ariaLabel="좌측 탐색기 너비 조절"
                  controlsId="pane-sidebar"
                  onChange={setSidebarWidth}
                  onToggleCollapse={toggleSidebar}
                />
              </>
            )}

            <section className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
              <div data-pane-region="stage" aria-label="장면 프리뷰 및 타임라인" className="shrink-0 flex flex-col">
                {previewOpen && <ScenePreview height={stageHeight} />}
                <SceneTimeline />
              </div>

              {previewOpen && (
                <SplitHandle
                  orientation="horizontal"
                  value={stageHeight}
                  min={LAYOUT_BOUNDS.stageHeight.min}
                  max={LAYOUT_BOUNDS.stageHeight.max}
                  defaultValue={LAYOUT_DEFAULTS.stageHeight}
                  ariaLabel="장면 프리뷰 높이 조절"
                  controlsId="pane-stage-preview"
                  onChange={setStageHeight}
                  onToggleCollapse={togglePreview}
                />
              )}

              <div ref={editorSplitRef} className="flex-1 flex min-h-0 overflow-hidden">
                {(editorMode === "split" || editorMode === "blocks") && (
                  <div
                    className={`min-h-0 min-w-0 overflow-hidden ${editorMode === "split" ? "shrink-0" : "flex-1"}`}
                    style={editorMode === "split" ? { width: `${blocksRatio}%` } : undefined}
                  >
                    <ScenarioBlockList />
                  </div>
                )}

                {editorMode === "split" && (
                  <SplitHandle
                    orientation="vertical"
                    value={blocksRatio}
                    min={LAYOUT_BOUNDS.blocksRatio.min}
                    max={LAYOUT_BOUNDS.blocksRatio.max}
                    defaultValue={LAYOUT_DEFAULTS.blocksRatio}
                    step={3}
                    scalePxToValue={Math.max(1, splitPxWidth / 100)}
                    ariaLabel="시나리오 블록과 코드 에디터 분할 비율 조절"
                    controlsId="pane-blocks"
                    onChange={setBlocksRatio}
                  />
                )}

                {(editorMode === "split" || editorMode === "code") && (
                  <div className="flex-1 min-w-0 min-h-0 overflow-hidden">
                    <CodeEditor />
                  </div>
                )}
              </div>
            </section>

            {inspectorOpen && (
              <>
                <SplitHandle
                  orientation="vertical"
                  invert
                  value={inspectorWidth}
                  min={LAYOUT_BOUNDS.inspectorWidth.min}
                  max={LAYOUT_BOUNDS.inspectorWidth.max}
                  defaultValue={LAYOUT_DEFAULTS.inspectorWidth}
                  ariaLabel="우측 속성 인스펙터 너비 조절"
                  controlsId="pane-inspector"
                  onChange={setInspectorWidth}
                  onToggleCollapse={toggleInspector}
                />
                <InspectorPanel width={inspectorWidth} />
              </>
            )}
          </>
        )}

        {activeWorkspace === "graph" && <FlowGraphView />}
        {activeWorkspace === "learn" && <LearningHub />}
      </main>

      <RunConsole />

      <CommandPalette />
      <ContextMenu />
      <SettingsModal />
      <ImageLightboxModal />

      {/* Screen reader polite live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </div>
  );
}
