import {useBench} from "../store/workbench";
import { useEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing } from "../lib/a11y";
import { ASSET_PANE_META, hasPane, PANE_META } from "../lib/dockLayout";
import { motionMs, playArrival, playMotion } from "../lib/motion";
import { getThemeMeta } from "../lib/themes";
import { formatScalePct, UI_SCALE_PRESETS } from "../lib/uiScale";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";

const FILE_LINE_RE = /([\w./\\-]+\.rpy):(\d+)/;

/** Dockable execution & lint console log pane */
export function ConsolePane() {
  const { logs, clearLogs, openFile, running, runGame, stopGame, lintGame, projectIndex, setStatus } = useEditorStore();
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const output = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    if (follow && output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [logs, follow]);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const openConsoleMenu = (x: number, y: number, entryLine?: string, triggerEl?: HTMLElement | null) => {
    const m = entryLine?.match(FILE_LINE_RE);
    const allText = logs.map((l) => l.line).join("\n");
    openContextMenu({
      x,
      y,
      label: "실행 콘솔 메뉴",
      triggerEl,
      items: [
        ...(m
          ? [
              {
                id: "con-jump",
                label: `오류 위치로 이동 (${m[1]}:L${m[2]})`,
                shortcut: "Enter",
                icon: "bullet_go" as const,
                onSelect: () =>
                  void openFile(
                    m[1].replace(/^game[\\/]/, "").replace(/\\/g, "/"),
                    Number(m[2]),
                    false,
                    { arrival: true },
                  ),
              },
              { type: "separator" as const },
            ]
          : []),
        ...(entryLine
          ? [
              {
                id: "con-copy-line",
                label: "선택 로그 줄 복사",
                icon: "page_copy" as const,
                onSelect: () => {
                  void navigator.clipboard?.writeText(entryLine).catch(() => {});
                  setStatus("로그 줄이 복사되었습니다.");
                },
              },
            ]
          : []),
        {
          id: "con-copy-all",
          label: "전체 로그 복사",
          icon: "page_copy",
          disabled: logs.length === 0,
          onSelect: () => {
            void navigator.clipboard?.writeText(allText).catch(() => {});
            setStatus(`전체 로그 ${logs.length}줄 복사됨`);
          },
        },
        { type: "separator" },
        {
          id: "con-run",
          label: running ? "실행 중지" : "Ren'Py 프로젝트 실행",
          shortcut: running ? "Shift+F5" : "F5",
          icon: running ? "control_stop_blue" : "control_play_blue",
          disabled: !projectIndex,
          onSelect: () => void (running ? stopGame() : runGame()),
        },
        {
          id: "con-lint",
          label: "문법 검사 (Lint)",
          shortcut: "Ctrl+Shift+L",
          icon: "shield",
          disabled: !projectIndex || running,
          onSelect: () => void lintGame(),
        },
        {
          id: "con-clear",
          label: "콘솔 로그 비우기",
          shortcut: "Ctrl+L",
          icon: "delete",
          disabled: logs.length === 0,
          onSelect: clearLogs,
        },
      ],
    });
  };

  const onLogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
      e.preventDefault();
      clearLogs();
      return;
    }
    if (logs.length === 0) return;
    const next = computeRovingIndex(selectedIdx, logs.length, e.key, { orientation: "vertical", wrap: false });
    if (next !== null) {
      e.preventDefault();
      setSelectedIdx(next);
      return;
    }
    if (e.key === "Enter") {
      const entry = logs[selectedIdx];
      const m = entry?.line.match(FILE_LINE_RE);
      if (m) {
        e.preventDefault();
        void openFile(
          m[1].replace(/^game[\\/]/, "").replace(/\\/g, "/"),
          Number(m[2]),
          false,
          { arrival: true },
        );
      }
    }
  };

  return (
    <>
    <div className="flex items-center gap-2 px-2 py-1 bg-[var(--ui-chrome-bg)] border-b border-[var(--ui-border)] text-[11px]">
      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} />자동 스크롤</label>
      <button type="button" className="win98-btn-compact" disabled={!logs.length} onClick={() => void navigator.clipboard.writeText(logs.map(l => l.line).join("\n"))
        .then(() => setStatus("로그를 복사했습니다.")).catch(() => setStatus("로그 복사에 실패했습니다."))}>전체 복사</button>
      <button type="button" className="win98-btn-compact" disabled={!logs.length} onClick={clearLogs}>비우기</button>
    </div>
    <div ref={output}
      id="run-console-drawer"
      role="log"
      tabIndex={0}
      data-pane-focus
      aria-label="Ren'Py 실행 및 Lint 로그"
      onKeyDown={onLogKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        openConsoleMenu(e.clientX, e.clientY, logs[selectedIdx]?.line, e.currentTarget);
      }}
      className="w-full h-full min-h-0 overflow-y-auto px-2 py-1.5 font-mono text-[11px] space-y-0.5 bg-[var(--ui-inset-bg)] text-[var(--ui-text)] ui-focus-inset"
    >
      {logs.length === 0 ? (
        <div className="ui-muted">실행(F5) 또는 Lint(Ctrl+Shift+L) 로그가 여기에 표시됩니다</div>
      ) : (
        logs.map((entry, idx) => {
          const m = entry.line.match(FILE_LINE_RE);
          const selected = idx === selectedIdx;
          const color =
            entry.stream === "stderr"
              ? "text-[var(--ui-danger)]"
              : entry.stream === "system"
                ? "text-[var(--ui-accent)]"
                : "text-[var(--ui-text)]";
          return (
            <div
              key={entry.id}
              onClick={() => setSelectedIdx(idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSelectedIdx(idx);
                openConsoleMenu(e.clientX, e.clientY, entry.line, e.currentTarget);
              }}
              className={`${color} whitespace-pre-wrap break-all px-1 rounded-sm ${
                selected ? "bg-[var(--ui-hover-bg)]" : ""
              }`}
            >
              {m ? (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() =>
                    void openFile(
                      m[1].replace(/^game[\\/]/, "").replace(/\\/g, "/"),
                      Number(m[2]),
                      false,
                      { arrival: true },
                    )
                  }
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
    </>
  );
}

/** Pinned global IDE status bar showing live active-pane keyboard hints and UI scale */
export function StatusBar() {
  const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
  const graph = useEditorStore((s) => s.graph);
  const asset = activeWorkspace === "gui";
  const work = useBench();
  const size = useEditorStore((s) => s.activeGuiDesign?.resolution);
  const {
    logs,
    statusMessage,
    statusSeq,
    dirty,
    running,
    cursorLine,
    cursorCol,
    uiTheme,
    openSettings,
    runtimeCaps,
  } = useEditorStore();

  const dockTree = useLayoutStore((s) => s.dockTree);
  const togglePane = useLayoutStore((s) => s.togglePane);
  const uiScale = useLayoutStore((s) => s.uiScale);
  const setUiScale = useLayoutStore((s) => s.setUiScale);
  const resetUiScale = useLayoutStore((s) => s.resetUiScale);

  const activePane = useUiOverlayStore((s) => s.activePane);
  const activeAssetPane = useUiOverlayStore((s) => s.activeAssetPane);
  const openPalette = useUiOverlayStore((s) => s.openPalette);
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);

  const errors = logs.filter(l => /error|exception|오류|실패/i.test(l.line)).length;
  const warnings = logs.filter(l => /warning|경고/i.test(l.line)).length;
  const [notice, setNotice] = useState(statusMessage);
  const noticeRef = useRef<HTMLDivElement | null>(null);
  const lastNoticeAtRef = useRef(0);
  const lastNoticeSeqRef = useRef(statusSeq);
  const accentTimerRef = useRef<number | null>(null);
  const accentRafRef = useRef<number | null>(null);
  const [noticeAccent, setNoticeAccent] = useState(false);
  useEffect(() => {
    setNotice(statusMessage);
    if (!statusMessage) {
      setNoticeAccent(false);
      return;
    }
    if (statusSeq !== lastNoticeSeqRef.current) {
      lastNoticeSeqRef.current = statusSeq;
      const now = Date.now();
      const shouldAnimate = now - lastNoticeAtRef.current >= 400;
      lastNoticeAtRef.current = now;
      if (shouldAnimate) {
        const reducedOrOff =
          document.documentElement.dataset.motion === "reduced" ||
          document.documentElement.dataset.motion === "off";
        playMotion(
          noticeRef.current,
          reducedOrOff
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "translateY(0)" }],
          "enter",
        );
        if (accentRafRef.current !== null) {
          window.cancelAnimationFrame(accentRafRef.current);
          accentRafRef.current = null;
        }
        if (accentTimerRef.current !== null) {
          window.clearTimeout(accentTimerRef.current);
          accentTimerRef.current = null;
        }
        setNoticeAccent(false);
        accentRafRef.current = window.requestAnimationFrame(() => {
          accentRafRef.current = null;
          setNoticeAccent(true);
          accentTimerRef.current = window.setTimeout(() => {
            accentTimerRef.current = null;
            setNoticeAccent(false);
          }, motionMs("mark"));
        });
      }
    }
    const id = window.setTimeout(() => {
      setNotice(null);
      setNoticeAccent(false);
    }, 5500);
    return () => {
      clearTimeout(id);
    };
  }, [statusMessage, statusSeq]);
  useEffect(() => () => {
    if (accentRafRef.current !== null) window.cancelAnimationFrame(accentRafRef.current);
    if (accentTimerRef.current !== null) window.clearTimeout(accentTimerRef.current);
  }, []);
  const themeMeta = getThemeMeta(uiTheme);
  const consoleVisible = hasPane(dockTree, "console");
  const paneMeta = PANE_META[activePane] ?? PANE_META.blocks;
  const assetPaneMeta = ASSET_PANE_META[activeAssetPane] ?? ASSET_PANE_META.asset_stage;
  const isMobile = runtimeCaps.is_mobile;

  const openScaleMenu = (x: number, y: number, triggerEl?: HTMLElement | null) => {
    openContextMenu({
      x,
      y,
      label: "UI 배율 빠른 선택",
      triggerEl,
      items: [
        ...UI_SCALE_PRESETS.map((s) => ({
          id: `scale-${s}`,
          label: `${Math.round(s * 100)}%${s === 1 ? " (기본)" : ""}`,
          checked: Math.abs(uiScale - s) < 0.01,
          onSelect: () => setUiScale(s),
        })),
        { type: "separator" as const },
        {
          id: "scale-reset",
          label: "100% 초기화",
          shortcut: "Ctrl+0",
          onSelect: resetUiScale,
        },
        {
          id: "scale-settings",
          label: "작업 공간 배치 설정…",
          onSelect: () => openSettings("layout"),
        },
      ],
    });
  };

  return (
    <footer
      aria-label="상태 표시줄"
      onContextMenu={(e) => {
        e.preventDefault();
        openContextMenu({
          x: e.clientX,
          y: e.clientY,
          label: "상태 표시줄 메뉴",
          items: [
            ...(!isMobile
              ? [
                  {
                    id: "sb-console",
                    label: "실행 콘솔 열기/닫기",
                    shortcut: "Ctrl+J",
                    checked: consoleVisible,
                    onSelect: () => togglePane("console"),
                  },
                ]
              : []),
            {
              id: "sb-goto",
              label: "줄 번호로 이동…",
              shortcut: "Ctrl+G",
              icon: "bullet_go",
              onSelect: () => openPalette("line"),
            },
            { type: "separator" },
            {
              id: "sb-scale-reset",
              label: `UI 배율 초기화 (${formatScalePct(uiScale)} → 100%)`,
              shortcut: "Ctrl+0",
              icon: "zoom",
              onSelect: resetUiScale,
            },
            {
              id: "sb-layout",
              label: "작업 공간 배치 설정…",
              icon: "layout",
              onSelect: () => openSettings("layout"),
            },
            {
              id: "sb-theme",
              label: "앱 테마 열기…",
              shortcut: "Ctrl+,",
              icon: "color_wheel",
              onSelect: () => openSettings("theme"),
            },
          ],
        });
      }}
      className="shrink-0 h-[28px] bg-[var(--ui-chrome-bg)] text-[var(--ui-text)] px-2 flex items-center justify-between gap-2 text-[10.5px] select-none border-t border-[var(--ui-border)]"
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        {!isMobile && (
          <>
            <button
              type="button"
              aria-pressed={consoleVisible}
              onClick={() => togglePane("console")}
              title="실행 콘솔 열기/닫기 (Ctrl+J)"
              className={`win98-btn-compact !min-h-[20px] !py-0 !px-1.5 shrink-0 text-[10px] ${
                consoleVisible ? "is-active" : ""
              }`}
            >
              <SilkIcon name="application_xp_terminal" size={11} />
              <span>콘솔</span>
              {logs.length > 0 && <span className="font-mono tabular-nums opacity-85">({logs.length})</span>}
            </button>

            {errors + warnings > 0 && (
              <button
                type="button"
                className="ui-status-pill ui-status-badge is-warn !py-0 !min-h-[20px] shrink-0 cursor-pointer tabular-nums"
                onClick={() => {
                  const ls = useLayoutStore.getState();
                  const alreadyVisible =
                    hasPane(ls.dockTree, "console") &&
                    useEditorStore.getState().activeWorkspace === "editor" &&
                    ls.maximizedPane === null;
                  if (alreadyVisible) {
                    const el = document.getElementById("pane-console");
                    if (el && el.getBoundingClientRect().height > 0) {
                      playArrival(el, "outline");
                    }
                  }
                  ls.ensurePaneVisible("console");
                }}
                title="로그에서 오류·경고 문구가 있는 줄 수"
              >
                오류 {errors} · 경고 {warnings}
              </button>
            )}
            {running && (
              <span className="ui-status-pill ui-status-badge is-ok !py-0 !min-h-[20px] shrink-0">
                실행 중
              </span>
            )}

            <span className="ui-divider-v" aria-hidden="true" />
          </>
        )}

        {activeWorkspace === "gui" ? (
          <>
            <span className="ui-status-pill is-neutral !py-0 !min-h-[20px] text-[10px] truncate shrink-0">
              {work.current?.data.kind === "gui" ? (work.editing ? "편집" : "탐색") + " · " + work.selection : "원본 보호"}
            </span>
            {!isMobile && (
              <div
                className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)] text-[10px] shrink-0"
                title={`[${assetPaneMeta.title}] ${assetPaneMeta.hints}`}
              >
                <SilkIcon name={assetPaneMeta.icon} size={11} />
                <span className="font-semibold text-[var(--ui-accent)]">{assetPaneMeta.shortTitle}</span>
              </div>
            )}
          </>
        ) : activeWorkspace === "graph" ? (
          <div
            className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)] text-[10px] shrink-0"
            title="[분기] F 맞춤 · +/- 확대/축소 · R 새로고침 · 더블클릭 코드 열기"
          >
            <SilkIcon name="chart_organisation" size={11} />
            <span className="font-semibold text-[var(--ui-accent)]">분기</span>
          </div>
        ) : activeWorkspace === "learn" ? (
          <div
            className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)] text-[10px] shrink-0"
            title="[학습] 방향키로 탭 전환"
          >
            <SilkIcon name="help" size={11} />
            <span className="font-semibold text-[var(--ui-accent)]">학습</span>
          </div>
        ) : !isMobile ? (
          <div
            className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)] text-[10px] shrink-0"
            title={`[${paneMeta.title}] ${paneMeta.hints}`}
          >
            <SilkIcon name={paneMeta.icon} size={11} />
            <span className="font-semibold text-[var(--ui-accent)]">{paneMeta.shortTitle}</span>
          </div>
        ) : null}
        <div
          ref={noticeRef}
          data-notice-accent={notice && noticeAccent ? "1" : undefined}
          className="ui-status-notice pl-2 pr-1 py-0.5 flex-1 min-w-0 truncate text-[10.5px] ui-muted"
        >
          {notice ?? (asset ? (work.dirty ? "수정 중" : "준비됨") : dirty ? "저장하지 않은 변경 사항" : "준비됨")}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {activeWorkspace === "gui" ? (
          work.current?.data.kind === "gui" && size ? (
            <span className="font-mono tabular-nums text-[10.5px] px-1.5 py-0.5 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)]">
              {size.width} × {size.height}
            </span>
          ) : null
        ) : activeWorkspace === "graph" ? (
          graph ? (
            <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)]">
              {graph.nodes.length}노드 · {graph.edges.length}연결
            </span>
          ) : null
        ) : activeWorkspace === "learn" ? null : (
          <button
            type="button"
            onClick={() => openPalette("line")}
            title="줄 번호로 이동 (Ctrl+G)"
            className="win98-plain-btn px-1.5 py-0.5 font-mono tabular-nums text-[10px] ui-row-hover rounded-sm"
          >
            Ln {cursorLine}, Col {cursorCol}
          </button>
        )}

        <button
          type="button"
          onClick={() => openSettings("layout")}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openScaleMenu(e.clientX, e.clientY, e.currentTarget);
          }}
          title="UI 배율 (클릭: 설정 · 우클릭: 빠른 배율 · Ctrl+휠 / Ctrl+0)"
          className="ui-status-pill is-info !py-0 !min-h-[20px] font-mono tabular-nums text-[10px] cursor-pointer"
        >
          {formatScalePct(uiScale)}
        </button>

        <button
          type="button"
          onClick={() => openSettings("theme")}
          title="앱 테마 열기 (Ctrl+,)"
          className="win98-plain-btn hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] ui-row-hover rounded-sm"
        >
          <SilkIcon name="color_wheel" size={11} />
          <span>{themeMeta.shortName}</span>
        </button>
      </div>
    </footer>
  );
}
