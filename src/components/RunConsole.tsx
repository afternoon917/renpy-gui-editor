import { ChevronDown, ChevronUp, Terminal, Trash2 } from "lucide-react";
import { useEditorStore } from "../store/editorStore";

const FILE_LINE_RE = /([\w./\\-]+\.rpy):(\d+)/;

export function RunConsole() {
  const { consoleOpen, setConsoleOpen, logs, clearLogs, statusMessage, running, openFile } = useEditorStore();

  return (
    <footer className={`shrink-0 border-t border-studio-border bg-[#090d14] flex flex-col ${consoleOpen ? "h-48" : "h-8"}`}>
      <div
        onClick={() => setConsoleOpen(!consoleOpen)}
        className="h-8 shrink-0 px-3 flex items-center justify-between cursor-pointer hover:bg-studio-panel/80 select-none text-[11px]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="font-semibold text-slate-200">실행 콘솔</span>
          {running && (
            <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">실행 중</span>
          )}
          <span className="text-studio-muted truncate">{statusMessage ?? "준비됨"}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {consoleOpen && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                clearLogs();
              }}
              className="p-1 rounded hover:bg-studio-elevated text-studio-muted hover:text-white"
              title="로그 비우기"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
          {consoleOpen ? <ChevronDown className="w-3.5 h-3.5 text-studio-muted" /> : <ChevronUp className="w-3.5 h-3.5 text-studio-muted" />}
        </div>
      </div>

      {consoleOpen && (
        <div className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[11px] space-y-0.5 bg-[#06090f]">
          {logs.length === 0 ? (
            <div className="text-studio-muted/60">실행 또는 Lint 로그가 여기에 표시됩니다.</div>
          ) : (
            logs.map((entry) => {
              const m = entry.line.match(FILE_LINE_RE);
              const color =
                entry.stream === "stderr"
                  ? "text-rose-300"
                  : entry.stream === "system"
                    ? "text-cyan-300"
                    : "text-slate-300";
              return (
                <div key={entry.id} className={`${color} whitespace-pre-wrap break-all`}>
                  {m ? (
                    <button
                      onClick={() => void openFile(m[1].replace(/^game[\\/]/, "").replace(/\\/g, "/"), Number(m[2]))}
                      className="underline hover:text-white text-left"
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
