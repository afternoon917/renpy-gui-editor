import { getThemeMeta } from "../lib/themes";
import { useEditorStore } from "../store/editorStore";
import { LAYOUT_BOUNDS, LAYOUT_DEFAULTS, useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";
import { SplitHandle } from "./ui/SplitHandle";

const FILE_LINE_RE = /([\w./\\-]+\.rpy):(\d+)/;

export function RunConsole() {
  const {
    consoleOpen,
    setConsoleOpen,
    logs,
    clearLogs,
    statusMessage,
    running,
    openFile,
    cursorLine,
    cursorCol,
    settings,
    toggleRustAccel,
    uiTheme,
    openSettings,
  } = useEditorStore();

  const consoleHeight = useLayoutStore((s) => s.consoleHeight);
  const setConsoleHeight = useLayoutStore((s) => s.setConsoleHeight);
  const openPalette = useUiOverlayStore((s) => s.openPalette);
  const themeMeta = getThemeMeta(uiTheme);

  return (
    <footer
      id="pane-console"
      data-pane-region="console"
      aria-label="실행 콘솔 및 상태 표시줄"
      className="shrink-0 flex flex-col"
    >
      {consoleOpen && (
        <SplitHandle
          orientation="horizontal"
          invert
          value={consoleHeight}
          min={LAYOUT_BOUNDS.consoleHeight.min}
          max={LAYOUT_BOUNDS.consoleHeight.max}
          defaultValue={LAYOUT_DEFAULTS.consoleHeight}
          ariaLabel="실행 콘솔 높이 조절"
          controlsId="run-console-drawer"
          onChange={setConsoleHeight}
          onToggleCollapse={() => setConsoleOpen(false)}
        />
      )}

      <div
        className="win98-panel flex flex-col"
        style={consoleOpen ? { height: consoleHeight } : undefined}
      >
        {/* Status bar row — no nested interactive buttons */}
        <div className="h-[26px] shrink-0 px-1.5 flex items-center justify-between gap-2 text-[10.5px] select-none">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              data-pane-focus
              aria-expanded={consoleOpen}
              aria-controls="run-console-drawer"
              onClick={() => setConsoleOpen(!consoleOpen)}
              title="실행 콘솔 토글 (Ctrl+J)"
              className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 shrink-0 text-[10px]"
            >
              <SilkIcon name="application_xp_terminal" size={11} />
              <span>콘솔</span>
              {logs.length > 0 && <span className="font-mono opacity-80">({logs.length})</span>}
              <SilkIcon name={consoleOpen ? "arrow_down" : "arrow_up"} size={10} />
            </button>

            {running && (
              <span className="px-1.5 py-0.5 bg-[var(--ui-success)] text-white text-[9.5px] font-bold rounded-sm shrink-0">
                실행 중
              </span>
            )}

            <div className="win98-inset-gray px-2 py-0.5 flex-1 truncate text-[var(--ui-text)] leading-none">
              {statusMessage ?? "준비됨 · Ctrl+K 명령 팔레트 · F6 영역 이동"}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {consoleOpen && (
              <button
                type="button"
                className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 text-[10px]"
                onClick={clearLogs}
                aria-label="콘솔 로그 비우기"
                title="로그 비우기"
              >
                <SilkIcon name="delete" size={11} />
              </button>
            )}
            <button
              type="button"
              onClick={() => openPalette("line")}
              title="줄 번호로 이동 (Ctrl+G)"
              className="win98-plain-btn px-1.5 py-0.5 font-mono text-[10px] ui-row-hover rounded-sm"
            >
              Ln {cursorLine}, Col {cursorCol}
            </button>
            <button
              type="button"
              onClick={() => void toggleRustAccel()}
              title="Rust SIMD 로딩 가속 전환"
              className="win98-plain-btn hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] ui-row-hover rounded-sm"
            >
              <SilkIcon name={settings.rust_accel_enabled ? "lightning" : "time"} size={11} />
              <span>{settings.rust_accel_enabled ? "Rust" : "순정"}</span>
            </button>
            <button
              type="button"
              onClick={() => openSettings("theme")}
              title="테마 설정 열기 (Ctrl+,)"
              className="win98-plain-btn hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] ui-row-hover rounded-sm"
            >
              <SilkIcon name="color_wheel" size={11} />
              <span>{themeMeta.shortName}</span>
            </button>
          </div>
        </div>

        {consoleOpen && (
          <div
            id="run-console-drawer"
            role="log"
            aria-label="Ren'Py 실행 및 Lint 로그"
            className="win98-inset flex-1 mx-1 mb-1 overflow-y-auto px-2 py-1 font-mono text-[11px] space-y-0.5 bg-[var(--ui-inset-bg)] text-[var(--ui-text)]"
          >
            {logs.length === 0 ? (
              <div className="ui-muted">실행(F5) 또는 Lint(Ctrl+Shift+L) 로그가 여기에 표시됩니다.</div>
            ) : (
              logs.map((entry) => {
                const m = entry.line.match(FILE_LINE_RE);
                const color =
                  entry.stream === "stderr"
                    ? "text-[var(--ui-danger)]"
                    : entry.stream === "system"
                      ? "text-[var(--ui-accent)]"
                      : "text-[var(--ui-text)]";
                return (
                  <div key={entry.id} className={`${color} whitespace-pre-wrap break-all`}>
                    {m ? (
                      <button
                        type="button"
                        onClick={() => void openFile(m[1].replace(/^game[\\/]/, "").replace(/\\/g, "/"), Number(m[2]))}
                        className="win98-plain-btn underline text-left"
                      >
                        {entry.line}
                      </button>
                    ) : (
                      entry.line
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </footer>
  );
}
