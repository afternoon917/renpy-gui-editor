import { checkEngine } from "../lib/api";
import type { DockNode } from "../lib/dockLayout";
import { useEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing, useFocusTrap } from "../lib/a11y";
import { ALL_DOCK_PANES, hasPane, PANE_META } from "../lib/dockLayout";
import { BUILTIN_PRESETS } from "../lib/dockPresets";
import { UI_THEMES } from "../lib/themes";
import { formatScalePct, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_PRESETS } from "../lib/uiScale";
import { type SettingsTab, useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";

function LayoutDiagram({ node }: { node: DockNode }) {
  if (node.type !== "split") return <span className="block w-full h-full rounded-sm bg-[var(--ui-accent)] opacity-60" />;
  return <span className={`flex gap-0.5 h-full w-full ${node.direction === "column" ? "flex-col" : ""}`}>
    {node.children.map((child,i) => <span key={child.id} style={{ flex: node.sizes[i] }}><LayoutDiagram node={child} /></span>)}
  </span>;
}

export function SettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
    settingsTab,
    setSettingsTab,
    settings,
    runtimeCaps,
    updateSettings,
    uiTheme,
    setUiTheme,
  } = useEditorStore();

  const {
    dockTree,
    activePresetId,
    customPresets,
    uiScale,
    applyPreset,
    saveCustomPreset,
    deleteCustomPreset,
    togglePane,
    setUiScale,
    resetUiScale,
    resetLayout,
  } = useLayoutStore();

  const announce = useUiOverlayStore((s) => s.announce);

  const [check, setCheck] = useState("");
  const [draft, setDraft] = useState(settings);
  useEffect(() => setCheck(""), [draft, settingsOpen]);
  const [presetName, setPresetName] = useState("");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
    theme: null,
    layout: null,
    engine: null,
  });
  const radioRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (settingsOpen) setDraft(settings);
  }, [settingsOpen, settings]);

  useFocusTrap(dialogRef, settingsOpen, {
    initialFocusRef: { current: tabRefs.current[settingsTab] } as React.RefObject<HTMLElement | null>,
    restoreFocus: true,
    onEscape: () => setSettingsOpen(false),
  });

  if (!settingsOpen) return null;

  const tabs: { id: SettingsTab; label: string; icon: "color_wheel" | "layout" | "cog" }[] = [
    { id: "theme", label: `테마 설정 (${UI_THEMES.length}종)`, icon: "color_wheel" },
    { id: "layout", label: "화면 · 레이아웃", icon: "layout" },
    { id: "engine", label: "엔진 연결", icon: "cog" },
  ];

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (isImeComposing(e)) return;
    const nextIdx = computeRovingIndex(idx, tabs.length, e.key, { orientation: "horizontal", wrap: true });
    if (nextIdx !== null) {
      e.preventDefault();
      const next = tabs[nextIdx].id;
      setSettingsTab(next);
      window.setTimeout(() => tabRefs.current[next]?.focus(), 0);
    }
  };

  const onThemeRadioKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (isImeComposing(e)) return;
    const nextIdx = computeRovingIndex(idx, UI_THEMES.length, e.key, {
      orientation: "grid",
      cols: e.currentTarget.parentElement && getComputedStyle(e.currentTarget.parentElement).gridTemplateColumns.split(" ").length === 1 ? 1 : 2,
      wrap: true,
    });
    if (nextIdx !== null) {
      e.preventDefault();
      const target = UI_THEMES[nextIdx];
      setUiTheme(target.id);
      radioRefs.current[target.id]?.focus();
    }
  };

  const handleSavePreset = () => {
    const saved = saveCustomPreset(presetName);
    if (saved) {
      setPresetName("");
      announce(`레이아웃 프리셋 저장됨: ${saved.name}`);
    }
  };

  const saveEngineSettings = async () => {
    try {
      await updateSettings(draft);
    } catch (error) {
      setCheck(`저장 실패 · ${String(error)}`);
      return;
    }
    announce("엔진 설정이 저장되었습니다");
    setSettingsOpen(false);
  };

  const titleText =
    settingsTab === "theme"
      ? "테마 설정"
      : settingsTab === "layout"
        ? "화면 · 레이아웃 — UI 배율 & 블록 프리셋"
        : "Ren'Py 엔진 연결 설정";
  const titleIcon = settingsTab === "theme" ? "color_wheel" : settingsTab === "layout" ? "layout" : "cog";

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/45 flex items-center justify-center p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="window w-full max-w-[680px] max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (settingsTab === "engine" && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            void saveEngineSettings();
          }
        }}
      >
        <div className="title-bar shrink-0">
          <div id="settings-modal-title" className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name={titleIcon} size={14} />
            <span>{titleText}</span>
          </div>
          <div className="title-bar-controls">
            <button type="button" aria-label="Close" onClick={() => setSettingsOpen(false)} />
          </div>
        </div>

        <div className="window-body p-3 space-y-3 text-[11px] flex-1 overflow-y-auto min-h-0">
          {/* APG Tablist (3 Tabs) */}
          <div role="tablist" aria-label="설정 분류" className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[var(--ui-border)]">
            {tabs.map((t, idx) => (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                id={`settings-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={settingsTab === t.id}
                aria-controls={`settings-panel-${t.id}`}
                tabIndex={settingsTab === t.id ? 0 : -1}
                className={`win98-btn-compact ${settingsTab === t.id ? "is-active" : ""}`}
                onClick={() => setSettingsTab(t.id)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
              >
                <SilkIcon name={t.icon} size={13} />
                <span>{t.label}</span>
              </button>
            ))}
            <span className="ml-auto text-[10px] ui-muted hidden sm:inline">
              {settingsTab === "engine" ? "저장을 눌러 적용" : "변경 즉시 반영·자동 저장"}
            </span>
          </div>

          {settingsTab === "theme" && (
            <div id="settings-panel-theme" role="tabpanel" aria-labelledby="settings-tab-theme" className="space-y-3">
              <p className="ui-muted">처음 실행하면 시스템 설정에 맞춰 Primer 라이트 또는 다크를 사용합니다.</p>
              <div role="radiogroup" aria-label="UI 디자인 테마 목록" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {UI_THEMES.map((t, idx) => {
                  const selected = uiTheme === t.id;
                  return (
                    <button
                      key={t.id}
                      ref={(el) => {
                        radioRefs.current[t.id] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setUiTheme(t.id)}
                      onKeyDown={(e) => onThemeRadioKeyDown(e, idx)}
                      className="win98-plain-btn theme-card"
                      title={t.description}
                    >
                      <span className="theme-sample" aria-hidden="true" style={{ background: t.swatches[0], color: t.swatches[2] }}>
                        <span style={{ background: t.swatches[1] }} />
                        <span style={{ background: t.swatches[1] }} />
                      </span>
                      <span className="min-w-0 text-left">
                        <strong className="block text-[12px]">{t.name}</strong>
                        <span className="ui-muted">{t.badge} · {t.isDark ? "다크" : "라이트"}</span>
                      </span>
                      <span className="theme-check" aria-hidden="true">{selected ? "✓" : ""}</span>
                    </button>
                  );
                })}
              </div>

              <details className="ui-muted">
                <summary className="cursor-pointer">테마 설명 및 라이선스</summary>
                {UI_THEMES.map(t => <p className="mt-2" key={t.id}><b>{t.name}</b> · {t.library} ({t.license})<br />{t.description}</p>)}
              </details>
              <div className="flex justify-end pt-1">
                <button type="button" className="win98-btn-compact win98-btn-primary" onClick={() => setSettingsOpen(false)}>
                  닫기
                </button>
              </div>
            </div>
          )}

          {settingsTab === "layout" && (
            <div id="settings-panel-layout" role="tabpanel" aria-labelledby="settings-tab-layout" className="space-y-3">
              {/* UI Scale Controls */}
              <fieldset className="p-2.5 space-y-2">
                <legend className="flex items-center gap-1">
                  <SilkIcon name="zoom" size={12} /> UI 스케일 (배율)
                </legend>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    aria-label="UI 스케일 배율 슬라이더"
                    min={Math.round(UI_SCALE_MIN * 100)}
                    max={Math.round(UI_SCALE_MAX * 100)}
                    step={5}
                    value={Math.round(uiScale * 100)}
                    onChange={(e) => setUiScale(Number(e.target.value) / 100)}
                    className="flex-1"
                  />
                  <span className="w-[46px] text-right font-mono font-bold text-[12px] text-[var(--ui-accent)]">
                    {formatScalePct(uiScale)}
                  </span>
                  <button type="button" className="win98-btn-compact !min-h-[22px]" onClick={resetUiScale}>
                    100% 초기화
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {UI_SCALE_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={Math.abs(uiScale - s) < 0.01}
                      onClick={() => setUiScale(s)}
                      className={`win98-btn-compact !min-h-[21px] !px-2 text-[10px] font-mono ${
                        Math.abs(uiScale - s) < 0.01 ? "is-active" : ""
                      }`}
                    >
                      {Math.round(s * 100)}%
                    </button>
                  ))}
                  <span className="ml-auto text-[10px] ui-muted">
                    Ctrl + 마우스 휠 (±5%) · Ctrl + + / - / 0
                  </span>
                </div>
              </fieldset>

              {/* Built-in Layout Presets */}
              <fieldset className="p-2.5 space-y-2">
                <legend className="flex items-center gap-1">
                  <SilkIcon name="layout" size={12} /> 내장 레이아웃 프리셋 ({BUILTIN_PRESETS.length}종)
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {BUILTIN_PRESETS.map((p) => {
                    const active = activePresetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          applyPreset(p.id);
                          announce(`레이아웃 프리셋 적용됨: ${p.name}`);
                        }}
                        className={`win98-plain-btn text-left p-2 rounded border flex flex-col gap-1 ui-focus-inset ${
                          active
                            ? "bg-[var(--ui-hover-bg)] border-2 border-[var(--ui-accent)]"
                            : "bg-[var(--ui-surface-alt)] border border-[var(--ui-border)] hover:border-[var(--ui-accent)]"
                        }`}
                      >
                        <div className="font-bold text-[11.5px] text-[var(--ui-text)] flex items-center gap-1.5">
                          {active && <SilkIcon name="accept" size={12} />}
                          <span aria-hidden="true" className="inline-block w-14 h-8"><LayoutDiagram node={p.build()} /></span>
                          <span>{p.name}</span>
                          {p.id === "compact" && <span className="lg:hidden">작은 창 추천</span>}
                        </div>
                        <div className="text-[10px] ui-muted leading-snug">{p.description}</div>
                        <div className="text-[9.5px] font-mono text-[var(--ui-accent)]">{p.summary}</div>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Custom Presets */}
              <fieldset className="p-2.5 space-y-2">
                <legend>내 커스텀 프리셋 저장 / 불러오기</legend>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSavePreset();
                      }
                    }}
                    placeholder="현재 창 배치 + UI 배율 이름 (예: 듀얼모니터)"
                    className="flex-1 min-w-0 h-[24px] px-2"
                  />
                  <button
                    type="button"
                    disabled={!presetName.trim()}
                    onClick={handleSavePreset}
                    className="win98-btn-compact win98-btn-primary shrink-0"
                  >
                    <SilkIcon name="disk" size={12} /> 현재 배치 저장
                  </button>
                </div>
                {customPresets.length === 0 ? (
                  <div className="text-[10px] ui-muted py-1">
                    창 헤더를 드래그해 자유롭게 배치한 뒤 이름을 입력하여 저장할 수 있습니다.
                  </div>
                ) : (
                  <div className="space-y-1 max-h-[140px] overflow-y-auto">
                    {customPresets.map((cp) => {
                      const active = activePresetId === cp.id;
                      return (
                        <div
                          key={cp.id}
                          className={`flex items-center justify-between gap-2 px-2 py-1 border rounded-sm ${
                            active ? "bg-[var(--ui-hover-bg)] border-[var(--ui-accent)]" : "bg-[var(--ui-surface-alt)] border-[var(--ui-border)]"
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-1.5">
                            {active && <SilkIcon name="accept" size={11} />}
                            <span className="font-bold truncate">{cp.name}</span>
                            <span className="text-[9.5px] font-mono ui-muted shrink-0">
                              {Math.round(cp.uiScale * 100)}%
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              className="win98-btn-compact !min-h-[20px] !px-2 text-[10px]"
                              onClick={() => {
                                applyPreset(cp.id);
                                announce(`내 프리셋 불러옴: ${cp.name}`);
                              }}
                            >
                              불러오기
                            </button>
                            <button
                              type="button"
                              aria-label={`${cp.name} 삭제`}
                              className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
                              onClick={() => { if (window.confirm(`‘${cp.name}’ 배치를 삭제할까요?`)) deleteCustomPreset(cp.id); }}
                            >
                              <SilkIcon name="delete" size={11} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              {/* Visible Panes */}
              <fieldset className="p-2.5 space-y-2">
                <legend>표시할 창 블록 (7종)</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {ALL_DOCK_PANES.map((paneId) => {
                    const checked = hasPane(dockTree, paneId);
                    return (
                      <div key={paneId} className="field-row inline-flex items-center gap-1">
                        <input
                          id={`chk-pane-${paneId}`}
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePane(paneId)}
                        />
                        <label htmlFor={`chk-pane-${paneId}`}>{PANE_META[paneId].title}</label>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] ui-muted">
                    창 헤더를 드래그해 상/하/좌/우 분할 · 중앙 탭 합치기 · Shift+중앙 맞바꾸기
                  </span>
                  <button type="button" className="win98-btn-compact" onClick={() => { if (window.confirm("기본 화면 배치로 초기화할까요?")) resetLayout(); }}>
                    <SilkIcon name="arrow_refresh" size={12} /> 기본 레이아웃 복원
                  </button>
                </div>
              </fieldset>

              <div className="flex justify-end pt-1">
                <button type="button" className="win98-btn-compact win98-btn-primary" onClick={() => setSettingsOpen(false)}>
                  닫기
                </button>
              </div>
            </div>
          )}

          {settingsTab === "engine" && (
            <div id="settings-panel-engine" role="tabpanel" aria-labelledby="settings-tab-engine" className="space-y-3">
              {runtimeCaps.is_mobile && (
                <div className="win98-inset px-2.5 py-2 text-[10.5px] ui-tip space-y-0.5">
                  <div className="font-bold">Android 태블릿 실행 환경 안내</div>
                  <p>
                    스크립트 파싱·장면 프리뷰·플로우차트·GUI 디자인 컴파일은 태블릿 내장 <b>Rust 코어 엔진</b>으로 네이티브 실행됩니다. 실제 Ren&apos;Py 게임 실행(F5), Lint 검사 및 배포판 빌드는 ZIP으로 백업 후 Windows PC에서 실행해 주세요.
                  </p>
                </div>
              )}
              <fieldset className="p-2.5 space-y-2">
                <legend>실행 엔진 모드</legend>
                <div className="field-row">
                  <input
                    id="mode-rust"
                    type="radio"
                    checked={draft.engine_mode === "rust_loader"}
                    onChange={() => setDraft({ ...draft, engine_mode: "rust_loader" })}
                  />
                  <label htmlFor="mode-rust"><b>Rust 가속 Ren&apos;Py 8.6.2</b> (afternoon917/renpy-rust-loader)</label>
                </div>
                <div className="field-row">
                  <input
                    id="mode-sdk"
                    type="radio"
                    checked={draft.engine_mode === "sdk_exe"}
                    onChange={() => setDraft({ ...draft, engine_mode: "sdk_exe" })}
                  />
                  <label htmlFor="mode-sdk"><b>일반 Ren&apos;Py SDK</b> (renpy.exe 직접 지정)</label>
                </div>
              </fieldset>

              {draft.engine_mode === "rust_loader" ? (
                <fieldset className="p-2.5 space-y-2">
                  <legend>renpy-rust-loader 옵션</legend>
                  <label className="block space-y-0.5">
                    <span>폴더 경로 (renpy.py 위치)</span>
                    <input
                      value={draft.rust_loader_dir}
                      onChange={(e) => setDraft({ ...draft, rust_loader_dir: e.target.value })}
                      placeholder="예: C:\Dev\renpy-rust-loader"
                      className="w-full h-[24px] px-1.5 font-mono"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <span>Python 실행 파일 (비워두면 uv run python)</span>
                    <input
                      value={draft.python_exe}
                      onChange={(e) => setDraft({ ...draft, python_exe: e.target.value })}
                      placeholder="비워두기 권장"
                      className="w-full h-[24px] px-1.5 font-mono"
                    />
                  </label>
                  <div className="field-row">
                    <input
                      id="chk-rust-accel"
                      type="checkbox"
                      checked={draft.rust_accel_enabled}
                      onChange={(e) => setDraft({ ...draft, rust_accel_enabled: e.target.checked })}
                    />
                    <label htmlFor="chk-rust-accel">Rust SIMD 로딩 가속 활성화 (RENPY_RUST_DISABLE=0)</label>
                  </div>
                  <div className="field-row">
                    <input
                      id="chk-rpyc-prefetch"
                      type="checkbox"
                      checked={draft.rpyc_prefetch_enabled}
                      onChange={(e) => setDraft({ ...draft, rpyc_prefetch_enabled: e.target.checked })}
                    />
                    <label htmlFor="chk-rpyc-prefetch">병렬 .rpyc 프리페치 (RENPY_RUST_RPYC_PREFETCH=1)</label>
                  </div>
                </fieldset>
              ) : (
                <fieldset className="p-2.5 space-y-2">
                  <legend>Ren&apos;Py SDK 실행 파일</legend>
                  <label className="block space-y-0.5">
                    <span>경로 (폴더를 입력하면 renpy.exe를 자동으로 찾습니다)</span>
                    <input
                      value={draft.sdk_exe_path}
                      onChange={(e) => setDraft({ ...draft, sdk_exe_path: e.target.value })}
                      placeholder="예: C:\renpy-8.6.2-sdk\renpy.exe"
                      className="w-full h-[24px] px-1.5 font-mono"
                    />
                  </label>
                </fieldset>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                <button type="button" className="win98-btn-compact" onClick={() => {
                  setCheck("확인 중…");
                  void checkEngine(draft).then(setCheck).catch(e => setCheck(String(e)));
                }}>엔진 경로 확인</button>
                <span role="status" className="flex-1 break-all">{check}</span>
                <button type="button" className="win98-btn-compact" onClick={() => setSettingsOpen(false)}>
                  취소
                </button>
                <button
                  type="button"
                  className="win98-btn-compact win98-btn-primary"
                  onClick={() => void saveEngineSettings()}
                  title="저장 (Ctrl+Enter)"
                >
                  저장 <kbd className="text-[9px] font-mono opacity-80 ml-1">Ctrl+↵</kbd>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
