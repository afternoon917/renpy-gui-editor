import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";

const FILE_LINE_RE = /([\w./\\-]+\.rpy):(\d+)/;

export function RunConsole() {
  const { consoleOpen, setConsoleOpen, logs, clearLogs, statusMessage, running, openFile } = useEditorStore();

  return (
    <footer className={`shrink-0 win98-panel flex flex-col ${consoleOpen ? "h-44" : "h-7"}`}>
      <div
        onClick={() => setConsoleOpen(!consoleOpen)}
        className="h-7 shrink-0 px-1.5 flex items-center justify-between gap-2 cursor-pointer text-[11px] select-none"
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div className="win98-inset-gray px-1.5 py-0.5 flex items-center gap-1 shrink-0">
            <SilkIcon name="application_xp_terminal" size={12} />
            <span className="font-bold">실행 콘솔</span>
          </div>
          {running && (
            <span className="px-1.5 py-0.5 bg-[var(--ui-success)] text-white text-[10px] font-bold rounded-sm shrink-0">
              실행 중
            </span>
          )}
          <div className="win98-inset-gray px-2 py-0.5 flex-1 truncate text-[var(--ui-text)]">
            {statusMessage ?? "준비됨"}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {consoleOpen && (
            <button
              type="button"
              className="win98-btn-compact !min-h-[19px] !px-1"
              onClick={(e) => {
                e.stopPropagation();
                clearLogs();
              }}
              title="로그 비우기"
            >
              <SilkIcon name="delete" size={11} />
            </button>
          )}
          <button type="button" className="win98-btn-compact !min-h-[19px] !px-1" title={consoleOpen ? "접기" : "펼치기"}>
            <SilkIcon name={consoleOpen ? "arrow_down" : "arrow_up"} size={11} />
          </button>
        </div>
      </div>

      {consoleOpen && (
        <div className="win98-inset flex-1 mx-1 mb-1 overflow-y-auto px-2 py-1 font-mono text-[11px] space-y-0.5 bg-[var(--ui-inset-bg)] text-[var(--ui-text)]">
          {logs.length === 0 ? (
            <div className="ui-muted">실행 또는 Lint 로그가 여기에 표시됩니다.</div>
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
    </footer>
  );
}
