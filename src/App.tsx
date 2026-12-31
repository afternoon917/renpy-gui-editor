import { useEffect, useRef } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DockRenderer } from "./components/dock/DockRenderer";
import { ExportGameModal } from "./components/ExportGameModal";
import { FlowGraphView } from "./components/FlowGraphView";
import {AssetWorkspace} from "./components/AssetWorkspace";
import {useBench,recover,leaveDraft} from "./store/workbench";
import { ImageLightboxModal } from "./components/ImageLightboxModal";
import { LearningHub } from "./components/LearningHub";
import { NewProjectModal } from "./components/NewProjectModal";
import { ProjectHubModal } from "./components/ProjectHubModal";
import { StatusBar } from "./components/RunConsole";
import { SettingsModal } from "./components/SettingsModal";
import { Toolbar } from "./components/Toolbar";
import { ContextMenu } from "./components/ui/ContextMenu";
import { useAutoPreview } from "./components/useAutoPreview";
import { cyclePaneRegion, installFocusModalityTracker, isImeComposing, isTextUndoTarget } from "./lib/a11y";
import * as api from "./lib/api";
import { isCloseApproved, setCloseApproved, shouldBlockBrowserKey, uiScaleKeyAction } from "./lib/browserKeys";
import { confirmAction, confirmUnsaved } from "./lib/confirmDialog";
import { isAnyModalOpen } from "./lib/modalState";
import { applyMotionLevel, playMotion } from "./lib/motion";
import { openCodeSearch, toggleEditorPane, toggleMaximizeActivePane } from "./lib/paneCommands";
import { applyUiScale, formatScalePct, UI_SCALE_KEY_STEP, UI_SCALE_WHEEL_STEP } from "./lib/uiScale";
import { discardScriptRecovery, flushScriptRecovery, useEditorStore } from "./store/editorStore";
import { useLayoutStore } from "./store/layoutStore";
import { useUiOverlayStore } from "./store/uiOverlayStore";

export function App() {
  const {
    init,
    projectIndex,
    activeFile,
    dirty,
    activeWorkspace,
    saveWorkspace,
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
  const mainRef = useRef<HTMLElement | null>(null);
  useAutoPreview();
  const prevWorkspaceRef = useRef(activeWorkspace);

  useEffect(() => {
    if (prevWorkspaceRef.current !== activeWorkspace) {
      prevWorkspaceRef.current = activeWorkspace;
      playMotion(mainRef.current, [{ opacity: 0.4 }, { opacity: 1 }], "fast");
    }
  }, [activeWorkspace]);

  useEffect(() => {
    void init();
    void applyUiScale(useLayoutStore.getState().uiScale);
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const onScheme = (ev: MediaQueryListEvent) => useEditorStore.getState().syncSystemTheme(ev.matches);
    mq?.addEventListener?.("change", onScheme);
    const mqMotion =
      typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const onMotionPref = () => applyMotionLevel();
    mqMotion?.addEventListener?.("change", onMotionPref);
    const uninstallFocus = installFocusModalityTracker();
    return () => {
      mq?.removeEventListener?.("change", onScheme);
      mqMotion?.removeEventListener?.("change", onMotionPref);
      uninstallFocus();
    };
  }, [init]);

  const work=useBench()
  useEffect(()=>{
    const canClose = async (): Promise<boolean> => {
      if (useUiOverlayStore.getState().inspectorDirty) {
        const proceed = await confirmAction({
          title: "미적용 속성 변경 사항",
          message: "속성 패널에 적용하지 않은 변경 사항이 있습니다. 저장하지 않고 종료할까요?",
          confirmLabel: "종료",
          cancelLabel: "취소",
          danger: true,
        });
        if (!proceed) return false;
      }
      const es = useEditorStore.getState();
      let discardScript = false;
      if (es.dirty) {
        const fname = es.activeFile ?? "스크립트";
        const choice = await confirmUnsaved({
          title: "저장하지 않은 스크립트",
          message: `‘${fname}’의 변경 사항을 저장하고 종료할까요?`,
          saveLabel: "저장하고 종료",
          discardLabel: "저장 안 함",
          cancelLabel: "취소",
        });
        if (choice === "cancel") return false;
        if (choice === "save") {
          const ok = await es.saveActiveFile();
          if (!ok) return false;
        }
        discardScript = choice === "discard";
      }
      if (!(await leaveDraft())) return false;
      // Only once the close is certain: a cancelled close keeps the buffer and its recovery copy.
      if (discardScript) discardScriptRecovery();
      return true;
    };

    // Also on desktop: a WebView reload would otherwise drop unsaved work without asking.
    // The native close flow asks through canClose, so it must not be asked (or blocked) again here.
    const guard=(e:BeforeUnloadEvent)=>{
      if(isCloseApproved())return
      const benchDirty=useBench.getState().dirty
      const scriptDirty=useEditorStore.getState().dirty
      const inspDirty=useUiOverlayStore.getState().inspectorDirty
      if(benchDirty){void recover()}
      if(scriptDirty)flushScriptRecovery()
      if(benchDirty||scriptDirty||inspDirty){e.preventDefault();e.returnValue=true}
    }
    const flush=()=>{
      // A window closing after "저장 안 함" is hidden too and must not write the copy back.
      if(!document.hidden||isCloseApproved())return
      flushScriptRecovery()
      if(useBench.getState().dirty)void recover()
    }
    window.addEventListener("beforeunload",guard)
    document.addEventListener("visibilitychange",flush)
    let stopClose=()=>{}
    if(api.isTauri()&&!/Android/i.test(navigator.userAgent)){
      let active=true
      let checking=false
      const listener=import("@tauri-apps/api/window").then(({getCurrentWindow})=>getCurrentWindow().onCloseRequested(async e=>{
        if(!active)return
        if(checking){e.preventDefault();return}
        checking=true
        try{
          const ok=await canClose()
          setCloseApproved(ok)
          if(!ok)e.preventDefault()
        }finally{
          checking=false
        }
      }))
      stopClose=()=>{active=false;void listener.then(stop=>stop())}
    }
    return ()=>{stopClose();window.removeEventListener("beforeunload",guard);document.removeEventListener("visibilitychange",flush)}
  },[])
  // Keep native OS title bar synchronized
  useEffect(() => {
    const proj = projectIndex?.name ?? "프로젝트 없음";
    const filePart = activeWorkspace === "gui" ? " · " + (work.current?.name ?? "에셋") + (work.dirty ? "*" : "") : activeFile ? ` [${activeFile}${dirty ? "*" : ""}]` : "";
    const title = `Ren'Py Studio — ${proj}${filePart}`;
    document.title = title;
    if (api.isTauri() && !/Android/i.test(navigator.userAgent)) {
      void import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title))
        .catch(() => {});
    }
  }, [projectIndex?.name, activeFile, dirty, activeWorkspace, work.current?.name, work.dirty]);

  // Global Ctrl + Mouse Wheel UI Scale (yields to React Flow canvas zoom and viewers that zoom themselves)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented) return;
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

  // Global desktop context menu guard: disable browser/WebView2 default web menu everywhere
  // and provide a native-feeling Cut/Copy/Paste/Select All menu on editable text inputs.
  useEffect(() => {
    const isEditableTextControl = (
      target: EventTarget | null,
    ): target is HTMLInputElement | HTMLTextAreaElement => {
      if (target instanceof HTMLTextAreaElement) return !target.disabled && !target.readOnly;
      if (target instanceof HTMLInputElement) {
        const type = target.type.toLowerCase();
        return (
          !target.disabled &&
          !target.readOnly &&
          ["text", "search", "url", "email", "tel", "password", "number"].includes(type)
        );
      }
      return false;
    };

    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      // The app menu would sit under a top-layer <dialog>, so its text fields keep the native one.
      if ((e.target as Element | null)?.closest("dialog[open]") && isEditableTextControl(e.target)) return;
      e.preventDefault();
      if (!isEditableTextControl(e.target)) return;

      const el = e.target;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      // number/email inputs do not expose selection offsets, only the selected text.
      const hasOffsets = el.selectionStart !== null;
      const selectedText = hasOffsets
        ? el.value.slice(start, end)
        : document.activeElement === el
          ? (window.getSelection()?.toString() ?? "")
          : "";
      const hasSel = selectedText.length > 0;

      const replaceSelection = (replacement: string) => {
        el.focus();
        // Works on the live selection of every input type and keeps the native undo history.
        try {
          if (replacement ? document.execCommand("insertText", false, replacement) : document.execCommand("delete")) return;
        } catch {
          // fall through to the value setter
        }
        if (!hasOffsets) return;
        const s = el.selectionStart ?? start;
        const en = el.selectionEnd ?? end;
        try {
          const setter = Object.getOwnPropertyDescriptor(
            el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
            "value",
          )?.set;
          const nextVal = el.value.slice(0, s) + replacement + el.value.slice(en);
          if (setter) setter.call(el, nextVal);
          else el.value = nextVal;
          el.setSelectionRange(s + replacement.length, s + replacement.length);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        } catch {
          // ignore
        }
      };

      useUiOverlayStore.getState().openContextMenu({
        x: e.clientX,
        y: e.clientY,
        label: "텍스트 편집 메뉴",
        triggerEl: el,
        items: [
          {
            id: "txt-cut",
            label: "잘라내기",
            shortcut: "Ctrl+X",
            icon: "content_cut",
            disabled: !hasSel,
            onSelect: () => {
              void navigator.clipboard?.writeText(selectedText).catch(() => {});
              replaceSelection("");
            },
          },
          {
            id: "txt-copy",
            label: "복사",
            shortcut: "Ctrl+C",
            icon: "page_copy",
            disabled: !hasSel,
            onSelect: () => {
              void navigator.clipboard?.writeText(selectedText).catch(() => {});
            },
          },
          {
            id: "txt-paste",
            label: "붙여넣기",
            shortcut: "Ctrl+V",
            icon: "content_paste",
            onSelect: () => {
              void navigator.clipboard
                ?.readText()
                .then((clip) => {
                  if (clip) replaceSelection(clip);
                })
                .catch(() => {
                  try {
                    document.execCommand("paste");
                  } catch {
                    // ignore
                  }
                });
            },
          },
          { type: "separator" },
          {
            id: "txt-select-all",
            label: "모두 선택",
            shortcut: "Ctrl+A",
            icon: "select_all",
            disabled: el.value.length === 0,
            onSelect: () => {
              el.focus();
              el.select();
            },
          },
        ],
      });
    };

    window.addEventListener("contextmenu", onGlobalContextMenu);
    return () => window.removeEventListener("contextmenu", onGlobalContextMenu);
  }, []);

  // Runs in the capture phase, before focus traps and draft guards, so nothing can let a reload,
  // save-page or print through. Scale keys end here so a focused viewer does not zoom as well.
  useEffect(() => {
    const onKeyDownCapture = (e: KeyboardEvent) => {
      const composing = isImeComposing(e);
      if (shouldBlockBrowserKey(e, composing || isAnyModalOpen())) e.preventDefault();
      const scale = composing ? null : uiScaleKeyAction(e);
      if (!scale) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const ls = useLayoutStore.getState();
      if (scale === "reset") ls.resetUiScale();
      else ls.stepUiScale(scale === "up" ? UI_SCALE_KEY_STEP : -UI_SCALE_KEY_STEP);
      useEditorStore.getState().setStatus(`UI 배율: ${formatScalePct(useLayoutStore.getState().uiScale)}`);
    };
    window.addEventListener("keydown", onKeyDownCapture, true);
    return () => window.removeEventListener("keydown", onKeyDownCapture, true);
  }, []);

  // Unified Windows-standard global keyboard accelerator router
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;

      const es = useEditorStore.getState();
      const os = useUiOverlayStore.getState();
      const ls = useLayoutStore.getState();
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      // F5 arrives already default-prevented by the browser-key guard above.
      if (isAnyModalOpen() || (e.defaultPrevented && e.key !== "F5")) return;

      // Pane cycling (WinUI F6 / Shift+F6)
      if (e.key === "F6" && !os.contextMenu) {
        e.preventDefault();
        cyclePaneRegion(e.shiftKey ? -1 : 1);
        return;
      }

      // Run / Stop (F5 / Shift+F5)
      if (e.key === "F5") {
        e.preventDefault();
        if (es.runtimeCaps.is_mobile) {
          setStatus("Android 태블릿에서는 게임 직접 실행을 지원하지 않습니다 (ZIP 백업 후 PC에서 실행)");
          return;
        }
        if (e.shiftKey) {
          if (es.running) void stopGame();
        } else if (es.projectIndex && !es.running) {
          void runGame();
        }
        return;
      }

      // Escape restores maximized pane or stops auto-preview when no overlay handles it
      if (e.key === "Escape" && !os.contextMenu) {
        if (es.activeWorkspace === "gui" && ls.assetMaximizedPane) {
          e.preventDefault();
          ls.setAssetMaximizedPane(null);
          os.announce("창 최대화 해제");
          return;
        }
        if (es.activeWorkspace === "editor" && ls.maximizedPane) {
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
        if (e.shiftKey && key === "m") {
          e.preventDefault();
          toggleMaximizeActivePane();
          return;
        }
        // The GUI CSS editor has no replace shortcut of its own; do not leave the workspace for it.
        if (key === "h" && !e.shiftKey && es.activeWorkspace !== "gui") {
          e.preventDefault();
          openCodeSearch("code-replace");
          return;
        }
        if (e.shiftKey && key === "n") {
          e.preventDefault();
          es.setNewProjectOpen(true);
          return;
        }
        if (e.shiftKey && key === "o") {
          e.preventDefault();
          es.setProjectHubOpen(true);
          return;
        }
        if (e.shiftKey && key === "e") {
          e.preventDefault();
          if (es.projectIndex) es.openExportModal();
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
        if(key==="s" && e.shiftKey && es.activeWorkspace==="gui"){
          e.preventDefault()
          if(useBench.getState().current?.data.kind==="gui")useBench.setState({rename:"duplicate"})
          return
        }
        if (key === "s" && !e.shiftKey) {
          e.preventDefault();
          void saveWorkspace();
          return;
        }
        if (key === "o" && !e.shiftKey) {
          e.preventDefault();
          if (!es.runtimeCaps.can_pick_directory) {
            es.setProjectHubOpen(true);
          } else {
            void api.pickProjectFolder().then((p) => {
              if (p) void openProjectPath(p);
            });
          }
          return;
        }
        if (e.key === ",") {
          e.preventDefault();
          openSettings("theme");
          return;
        }
        if (key === "b" && !e.shiftKey) {
          e.preventDefault();
          if (es.activeWorkspace === "gui") {
            ls.toggleAssetPane("asset_list");
            os.announce("에셋 목록 창 전환");
          } else {
            toggleEditorPane("sidebar");
          }
          return;
        }
        if (key === "j" && !e.shiftKey) {
          e.preventDefault();
          if (es.runtimeCaps.is_mobile) return;
          toggleEditorPane("console");
          return;
        }
        if (e.shiftKey && key === "l") {
          e.preventDefault();
          if (es.runtimeCaps.is_mobile) {
            setStatus("Android 태블릿에서는 Ren'Py Lint CLI를 지원하지 않습니다");
            return;
          }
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
          setWorkspace("gui");
          return;
        }
        if (!e.shiftKey && key === "4") {
          e.preventDefault();
          setWorkspace("learn");
          return;
        }
        if (
          (key === "z" || key === "y") &&
          !isTextUndoTarget(e.target) &&
          (es.activeWorkspace === "editor" || es.activeWorkspace === "gui")
        ) {
          e.preventDefault();
          if (key === "y" || e.shiftKey) redo();
          else undo();
          return;
        }
      }

      if (mod && e.altKey) {
        if (key === "b") {
          e.preventDefault();
          if (es.activeWorkspace === "gui") {
            ls.toggleAssetPane("asset_inspector");
            os.announce("에셋 속성 창 전환");
          } else {
            toggleEditorPane("inspector");
          }
          return;
        }
        if (key === "p") {
          e.preventDefault();
          toggleEditorPane("preview");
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
    saveWorkspace,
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

      <main ref={mainRef} className="flex-1 flex min-h-0 overflow-hidden bg-[var(--ui-bg)]">
        {activeWorkspace === "editor" && <DockRenderer />}
        {activeWorkspace === "graph" && <FlowGraphView />}
        {activeWorkspace === "gui" && <AssetWorkspace />}
        {activeWorkspace === "learn" && <LearningHub />}
      </main>

      <StatusBar />

      <CommandPalette />
      <ContextMenu />
      <SettingsModal />
      <ProjectHubModal />
      <NewProjectModal />
      <ExportGameModal />
      <ImageLightboxModal />
      <ConfirmDialog />

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </div>
  );
}
