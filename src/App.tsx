import { useEffect } from "react";
import { AssetSidebar } from "./components/AssetSidebar";
import { CodeEditor } from "./components/CodeEditor";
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
import * as api from "./lib/api";
import { useEditorStore } from "./store/editorStore";

export function App() {
  const { init, activeWorkspace, editorMode, saveActiveFile, openProjectPath, undo, redo } = useEditorStore();

  useEffect(() => {
    void init();
  }, [init]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        void saveActiveFile();
      } else if (key === "o") {
        e.preventDefault();
        void api.pickProjectFolder().then((p) => {
          if (p) void openProjectPath(p);
        });
      } else if (key === "z" && !(e.target as HTMLElement)?.closest(".cm-editor")) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === "y" && !(e.target as HTMLElement)?.closest(".cm-editor")) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saveActiveFile, openProjectPath, undo, redo]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--ui-bg)] text-[var(--ui-text)] overflow-hidden">
      <Toolbar />

      <main className="flex-1 flex min-h-0 overflow-hidden bg-[var(--ui-bg)]">
        {activeWorkspace === "editor" && (
          <>
            <AssetSidebar />

            <section className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
              <ScenePreview />
              <SceneTimeline />

              <div className="flex-1 flex min-h-0 overflow-hidden">
                {(editorMode === "split" || editorMode === "blocks") && (
                  <div
                    className={`min-h-0 overflow-hidden ${
                      editorMode === "split" ? "w-[44%] border-r border-[var(--ui-border)]" : "flex-1"
                    }`}
                  >
                    <ScenarioBlockList />
                  </div>
                )}
                {(editorMode === "split" || editorMode === "code") && (
                  <div className="flex-1 min-w-0 min-h-0 overflow-hidden">
                    <CodeEditor />
                  </div>
                )}
              </div>
            </section>

            <InspectorPanel />
          </>
        )}

        {activeWorkspace === "graph" && <FlowGraphView />}
        {activeWorkspace === "learn" && <LearningHub />}
      </main>

      <RunConsole />
      <SettingsModal />
      <ImageLightboxModal />
    </div>
  );
}
