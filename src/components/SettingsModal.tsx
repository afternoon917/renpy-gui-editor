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

export function SettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
    settingsTab,
    setSettingsTab,
    settings,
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

  const [draft, setDraft] = useState(settings);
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
    { id: "theme", label: "테마 설정 (7종)", icon: "color_wheel" },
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
      cols: 2,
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
    await updateSettings(draft);
    announce("엔진 설정이 저장되었습니다");
    setSettingsOpen(false);
  };

  const titleText =
    settingsTab === "theme"
      ? "테마 설정 — CSS 디자인 스킨 선택"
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
                className={`win98-btn-compact ${settingsTab === t.id ? "is-active win98-btn-primary" : ""}`}
                onClick={() => setSettingsTab(t.id)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
              >
                <SilkIcon name={t.icon} size={13} />
                <span>{t.label}</span>
              </button>
            ))}
            <span className="ml-auto text-[10px] ui-muted hidden sm:inline">
              변경 즉시 반영·자동 저장
            </span>
          </div>

          {settingsTab === "theme" && (
            <div id="settings-panel-theme" role="tabpanel" aria-labelledby="settings-tab-theme" className="space-y-3">
              <div className="win98-raised p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[12px] font-bold flex items-center gap-1.5">
                    <SilkIcon name="contrast" size={14} />
                    <span>기본 테마: Blades CSS (라이트 / 다크)</span>
                  </div>
                  <div className="text-[10.5px] ui-muted">
                    처음 실행 시 OS 다크모드 설정에 맞춰 Blades CSS가 자동 선택되며, 기본 Blades 테마는 Google Material Symbols 아이콘을, 레트로 테마는 클래식 Silk 아이콘을 사용합니다.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-pressed={uiTheme === "blades-light"}
                    className={`win98-btn-compact ${uiTheme === "blades-light" ? "is-active win98-btn-primary" : ""}`}
                    onClick={() => setUiTheme("blades-light")}
                  >
                    Blades 라이트
                  </button>
                  <button
                    type="button"
                    aria-pressed={uiTheme === "blades-dark"}
                    className={`win98-btn-compact ${uiTheme === "blades-dark" ? "is-active win98-btn-primary" : ""}`}
                    onClick={() => setUiTheme("blades-dark")}
                  >
                    Blades 다크
                  </button>
                </div>
              </div>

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
                      className={`win98-plain-btn text-left p-2.5 rounded border transition-all flex flex-col gap-1.5 ui-focus-inset ${
                        selected
                          ? "bg-[var(--ui-hover-bg)] border-2 border-[var(--ui-accent)]"
                          : "bg-[var(--ui-surface-alt)] border border-[var(--ui-border)] hover:border-[var(--ui-accent)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="font-bold text-[12px] text-[var(--ui-text)] flex items-center gap-1.5 truncate">
                          {selected && <SilkIcon name="accept" size={12} />}
                          <span className="truncate">{t.name}</span>
                        </span>
                        <span className="px-1.5 py-0.5 text-[9.5px] font-bold ui-badge shrink-0 text-[var(--ui-accent)]">
                          {t.badge}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {t.swatches.map((hex, i) => (
                          <span
                            key={`${t.id}-sw-${i}`}
                            className="w-6 h-3.5 rounded-sm border border-black/30 shrink-0"
                            style={{ backgroundColor: hex }}
                            title={hex}
                          />
                        ))}
                        <span className="ml-auto text-[10px] font-mono ui-muted">{t.isDark ? "DARK" : "LIGHT"}</span>
                      </div>
                      <p className="text-[10.5px] ui-muted leading-snug">{t.description}</p>
                      <div className="text-[9.5px] ui-muted font-mono pt-0.5 border-t border-[var(--ui-border)] flex items-center justify-between w-full">
                        <span>{t.library}</span>
                        <span>{t.license}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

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
                        Math.abs(uiScale - s) < 0.01 ? "is-active win98-btn-primary" : ""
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
                  <SilkIcon name="layout" size={12} /> 내장 레이아웃 프리셋 (5종)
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
                          <span>{p.name}</span>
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
                              onClick={() => deleteCustomPreset(cp.id)}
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
                  <button type="button" className="win98-btn-compact" onClick={resetLayout}>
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

              <div className="flex justify-end gap-2 pt-1">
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
