import {
  BookOpen,
  Code2,
  FolderOpen,
  GitBranch,
  LayoutGrid,
  Play,
  Redo2,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Undo2,
  Zap,
} from "lucide-react";
import * as api from "../lib/api";
import { useEditorStore } from "../store/editorStore";

export function Toolbar() {
  const {
    projectIndex,
    activeFile,
    dirty,
    undoStack,
    redoStack,
    activeWorkspace,
    editorMode,
    running,
    settings,
    setWorkspace,
    setEditorMode,
    setSettingsOpen,
    openProjectPath,
    openSample,
    saveActiveFile,
    undo,
    redo,
    toggleRustAccel,
    runGame,
    lintGame,
    stopGame,
  } = useEditorStore();

  const handleOpenFolder = async () => {
    const selected = await api.pickProjectFolder();
    if (selected) {
      await openProjectPath(selected);
    } else if (!api.isTauri()) {
      await openSample();
    }
  };

  return (
    <header className="h-12 shrink-0 border-b border-studio-border bg-studio-panel px-3 flex items-center justify-between gap-2 select-none">
      {/* Left: Brand & File Actions */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 pr-2 border-r border-studio-border">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center shadow-sm">
            <Sparkles className="w-4 h-4 text-slate-950" />
          </div>
          <div className="leading-tight hidden sm:block">
            <div className="text-sm font-bold text-white tracking-tight">Ren&apos;Py Studio</div>
            <div className="text-[10px] text-studio-muted truncate max-w-[140px]">
              {projectIndex?.name ?? "프로젝트 없음"}
              {activeFile ? ` · ${activeFile}` : ""}
              {dirty ? " •" : ""}
            </div>
          </div>
        </div>

        <button
          onClick={handleOpenFolder}
          className="px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-200 hover:bg-studio-elevated flex items-center gap-1.5 transition"
          title="프로젝트 폴더 열기 (Ctrl+O)"
        >
          <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden md:inline">열기</span>
        </button>

        <button
          onClick={() => void openSample()}
          className="px-2 py-1.5 rounded-md text-xs text-studio-muted hover:text-white hover:bg-studio-elevated transition hidden lg:inline-flex"
          title="한국어 샘플 프로젝트 다시 불러오기"
        >
          샘플
        </button>

        <button
          onClick={() => void saveActiveFile()}
          disabled={!activeFile}
          className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
            dirty
              ? "bg-indigo-600/90 hover:bg-indigo-500 text-white"
              : "text-slate-300 hover:bg-studio-elevated disabled:opacity-40"
          }`}
          title="저장 (Ctrl+S)"
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden md:inline">저장</span>
        </button>

        <div className="flex items-center border-l border-studio-border pl-1.5">
          <button
            onClick={undo}
            disabled={undoStack.length === 0}
            className="p-1.5 rounded hover:bg-studio-elevated text-slate-300 disabled:opacity-30 transition"
            title="실행 취소 (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            className="p-1.5 rounded hover:bg-studio-elevated text-slate-300 disabled:opacity-30 transition"
            title="다시 실행 (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center: Workspace Switcher */}
      <nav className="flex items-center bg-studio-bg p-0.5 rounded-lg border border-studio-border">
        <button
          onClick={() => setWorkspace("editor")}
          className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition ${
            activeWorkspace === "editor"
              ? "bg-studio-elevated text-white shadow-sm"
              : "text-studio-muted hover:text-slate-200"
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5 text-indigo-400" />
          <span>하이브리드 편집</span>
        </button>
        <button
          onClick={() => setWorkspace("graph")}
          className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition ${
            activeWorkspace === "graph"
              ? "bg-studio-elevated text-white shadow-sm"
              : "text-studio-muted hover:text-slate-200"
          }`}
        >
          <GitBranch className="w-3.5 h-3.5 text-emerald-400" />
          <span>분기 플로우차트</span>
        </button>
        <button
          onClick={() => setWorkspace("learn")}
          className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition ${
            activeWorkspace === "learn"
              ? "bg-indigo-600/30 text-indigo-200 ring-1 ring-indigo-500/40"
              : "text-studio-muted hover:text-slate-200"
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 text-amber-400" />
          <span>학습 가이드</span>
        </button>
      </nav>

      {/* Right: Editor mode & Ren'Py Runner */}
      <div className="flex items-center gap-1.5">
        {activeWorkspace === "editor" && (
          <div className="hidden xl:flex items-center bg-studio-bg p-0.5 rounded-md border border-studio-border mr-1">
            {(
              [
                ["split", "분할"],
                ["blocks", "블록"],
                ["code", "코드"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => setEditorMode(m)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition ${
                  editorMode === m ? "bg-studio-elevated text-white" : "text-studio-muted hover:text-slate-200"
                }`}
              >
                {m === "code" ? <Code2 className="w-3 h-3 inline mr-0.5" /> : null}
                {label}
              </button>
            ))}
          </div>
        )}

        <button
          onClick={() => void toggleRustAccel()}
          className={`px-2 py-1.5 rounded-md text-[11px] font-semibold flex items-center gap-1 border transition ${
            settings.rust_accel_enabled
              ? "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
              : "border-studio-border bg-studio-bg text-studio-muted hover:text-slate-200"
          }`}
          title="Ren'Py 8.6.2 Rust 로딩 가속 (RENPY_RUST_DISABLE 토글)"
        >
          <Zap className="w-3 h-3" />
          <span className="hidden lg:inline">{settings.rust_accel_enabled ? "Rust 가속" : "순정 모드"}</span>
        </button>

        <button
          onClick={() => void lintGame()}
          disabled={!projectIndex || running}
          className="px-2 py-1.5 rounded-md text-xs text-slate-200 hover:bg-studio-elevated flex items-center gap-1 disabled:opacity-40 transition"
          title="Ren'Py 문법 검사 (lint)"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span className="hidden xl:inline">Lint</span>
        </button>

        {running ? (
          <button
            onClick={() => void stopGame()}
            className="px-3 py-1.5 rounded-md text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white flex items-center gap-1.5 transition"
          >
            <Square className="w-3 h-3 fill-current" />
            중지
          </button>
        ) : (
          <button
            onClick={() => void runGame()}
            disabled={!projectIndex}
            className="px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 shadow-sm disabled:opacity-40 transition"
            title="Ren'Py로 프로젝트 실행"
          >
            <Play className="w-3 h-3 fill-current" />
            실행
          </button>
        )}

        <button
          onClick={() => setSettingsOpen(true)}
          className="p-1.5 rounded-md text-studio-muted hover:text-white hover:bg-studio-elevated transition"
          title="엔진 경로 및 환경 설정"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
