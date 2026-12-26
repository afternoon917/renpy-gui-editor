import * as api from "../lib/api";
import { getThemeMeta } from "../lib/themes";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";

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
    uiTheme,
    setWorkspace,
    setEditorMode,
    openSettings,
    toggleLightDark,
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

  const themeMeta = getThemeMeta(uiTheme);

  const handleOpenFolder = async () => {
    const selected = await api.pickProjectFolder();
    if (selected) {
      await openProjectPath(selected);
    } else if (!api.isTauri()) {
      await openSample();
    }
  };

  return (
    <header className="shrink-0 win98-panel select-none">
      {/* Window Title Bar */}
      <div className="title-bar !py-[3px] !px-[6px]">
        <div className="title-bar-text flex items-center gap-1.5 text-[12px] min-w-0">
          <SilkIcon name="script_code" size={14} />
          <span className="truncate">
            Ren&apos;Py Studio — {projectIndex?.name ?? "프로젝트 없음"}
            {activeFile ? ` [${activeFile}${dirty ? "*" : ""}]` : ""}
          </span>
          <span className="hidden md:inline-flex items-center px-1.5 py-0 text-[9.5px] font-normal bg-white/15 border border-white/30 rounded-sm shrink-0">
            {themeMeta.shortName}
          </span>
        </div>
        <div className="title-bar-controls shrink-0">
          <button
            type="button"
            aria-label="Help"
            title="학습 가이드 열기"
            onClick={() => setWorkspace("learn")}
          />
        </div>
      </div>

      {/* Main Toolstrip */}
      <div className="px-2 py-1 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ui-border)]">
        {/* Left: File Actions */}
        <div className="flex items-center gap-1">
          <button type="button" className="win98-btn-compact" onClick={() => void handleOpenFolder()} title="프로젝트 열기 (Ctrl+O)">
            <SilkIcon name="folder_explore" size={14} />
            <span>열기</span>
          </button>
          <button type="button" className="win98-btn-compact" onClick={() => void openSample()} title="Ren'Py 공식 예제(The Question) 열기">
            <SilkIcon name="book_open" size={14} />
            <span className="hidden lg:inline">공식 예제</span>
          </button>
          <button
            type="button"
            className={`win98-btn-compact ${dirty ? "win98-btn-primary" : ""}`}
            onClick={() => void saveActiveFile()}
            disabled={!activeFile}
            title="저장 (Ctrl+S)"
          >
            <SilkIcon name="disk" size={14} />
            <span>저장{dirty ? "*" : ""}</span>
          </button>

          <span className="w-px h-5 bg-[var(--ui-border-strong)] mx-1 opacity-60" />

          <button
            type="button"
            className="win98-btn-compact !px-1.5"
            onClick={undo}
            disabled={undoStack.length === 0}
            title="실행 취소 (Ctrl+Z)"
          >
            <SilkIcon name="arrow_undo" size={14} />
          </button>
          <button
            type="button"
            className="win98-btn-compact !px-1.5"
            onClick={redo}
            disabled={redoStack.length === 0}
            title="다시 실행 (Ctrl+Y)"
          >
            <SilkIcon name="arrow_redo" size={14} />
          </button>
        </div>

        {/* Center: Workspace Switcher */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={`win98-btn-compact ${activeWorkspace === "editor" ? "is-active" : ""}`}
            onClick={() => setWorkspace("editor")}
          >
            <SilkIcon name="application_split" size={14} />
            <span>하이브리드 편집</span>
          </button>
          <button
            type="button"
            className={`win98-btn-compact ${activeWorkspace === "graph" ? "is-active" : ""}`}
            onClick={() => setWorkspace("graph")}
          >
            <SilkIcon name="chart_organisation" size={14} />
            <span>분기 플로우차트</span>
          </button>
          <button
            type="button"
            className={`win98-btn-compact ${activeWorkspace === "learn" ? "is-active" : ""}`}
            onClick={() => setWorkspace("learn")}
          >
            <SilkIcon name="help" size={14} />
            <span>학습 가이드</span>
          </button>
        </div>

        {/* Right: Mode + Theme + Runner */}
        <div className="flex items-center gap-1">
          {activeWorkspace === "editor" && (
            <div className="hidden xl:flex items-center gap-0.5 mr-1">
              {(
                [
                  ["split", "분할", "application_view_columns"],
                  ["blocks", "블록", "application_view_list"],
                  ["code", "코드", "page_code"],
                ] as const
              ).map(([m, label, icon]) => (
                <button
                  key={m}
                  type="button"
                  className={`win98-btn-compact !px-1.5 ${editorMode === m ? "is-active" : ""}`}
                  onClick={() => setEditorMode(m)}
                >
                  <SilkIcon name={icon} size={13} />
                  <span>{label}</span>
                </button>
              ))}
              <span className="w-px h-5 bg-[var(--ui-border-strong)] mx-1 opacity-60" />
            </div>
          )}

          <button
            type="button"
            className={`win98-btn-compact ${settings.rust_accel_enabled ? "is-active" : ""}`}
            onClick={() => void toggleRustAccel()}
            title="Ren'Py 8.6.2 Rust 로딩 가속 (RENPY_RUST_DISABLE 토글)"
          >
            <SilkIcon name={settings.rust_accel_enabled ? "lightning" : "time"} size={14} />
            <span className="hidden md:inline">{settings.rust_accel_enabled ? "Rust 가속" : "순정 모드"}</span>
          </button>

          <button
            type="button"
            className="win98-btn-compact"
            onClick={() => void lintGame()}
            disabled={!projectIndex || running}
            title="Ren'Py 문법 검사 (lint)"
          >
            <SilkIcon name="shield" size={14} />
            <span className="hidden lg:inline">Lint</span>
          </button>

          {running ? (
            <button type="button" className="win98-btn-compact win98-btn-primary" onClick={() => void stopGame()}>
              <SilkIcon name="control_stop_blue" size={14} />
              <span>중지</span>
            </button>
          ) : (
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary"
              onClick={() => void runGame()}
              disabled={!projectIndex}
              title="Ren'Py로 프로젝트 실행"
            >
              <SilkIcon name="control_play_blue" size={14} />
              <span>실행</span>
            </button>
          )}

          <span className="w-px h-5 bg-[var(--ui-border-strong)] mx-0.5 opacity-60" />

          <button
            type="button"
            className="win98-btn-compact !px-1.5"
            onClick={toggleLightDark}
            title="Blades 라이트 / 다크 빠르게 전환"
          >
            <SilkIcon name="contrast" size={14} />
          </button>

          <button
            type="button"
            className="win98-btn-compact !px-1.5"
            onClick={() => openSettings("theme")}
            title="테마 설정 (Blades / 7.css / 98.css / PSone / Paper / DS)"
          >
            <SilkIcon name="color_wheel" size={14} />
            <span className="hidden xl:inline">테마</span>
          </button>

          <button
            type="button"
            className="win98-btn-compact !px-1.5"
            onClick={() => openSettings("engine")}
            title="엔진 경로 및 환경 설정"
          >
            <SilkIcon name="cog" size={14} />
          </button>
        </div>
      </div>
    </header>
  );
}
