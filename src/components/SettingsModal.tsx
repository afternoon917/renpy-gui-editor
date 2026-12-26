import { useEffect, useState } from "react";
import { UI_THEMES } from "../lib/themes";
import { useEditorStore } from "../store/editorStore";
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
  const [draft, setDraft] = useState(settings);

  useEffect(() => {
    if (settingsOpen) setDraft(settings);
  }, [settingsOpen, settings]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen, setSettingsOpen]);

  if (!settingsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="window w-full max-w-[640px] max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="title-bar shrink-0">
          <div className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name={settingsTab === "theme" ? "color_wheel" : "cog"} size={14} />
            <span>{settingsTab === "theme" ? "테마 설정 — CSS 디자인 스킨 선택" : "Ren'Py 엔진 연결 설정"}</span>
          </div>
          <div className="title-bar-controls">
            <button type="button" aria-label="Close" onClick={() => setSettingsOpen(false)} />
          </div>
        </div>

        <div className="window-body p-3 space-y-3 text-[11px] flex-1 overflow-y-auto min-h-0">
          {/* Tab Switcher */}
          <div className="flex items-center gap-1.5 pb-2 border-b border-[var(--ui-border)]">
            <button
              type="button"
              className={`win98-btn-compact ${settingsTab === "theme" ? "is-active win98-btn-primary" : ""}`}
              onClick={() => setSettingsTab("theme")}
            >
              <SilkIcon name="color_wheel" size={13} />
              <span>테마 설정 (7종)</span>
            </button>
            <button
              type="button"
              className={`win98-btn-compact ${settingsTab === "engine" ? "is-active win98-btn-primary" : ""}`}
              onClick={() => setSettingsTab("engine")}
            >
              <SilkIcon name="cog" size={13} />
              <span>엔진 연결</span>
            </button>
            <span className="ml-auto text-[10px] ui-muted">
              선택 즉시 반영·자동 저장됩니다
            </span>
          </div>

          {settingsTab === "theme" ? (
            <div className="space-y-3">
              {/* Highlighted Default Blades Light/Dark banner */}
              <div className="win98-raised p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[12px] font-bold flex items-center gap-1.5">
                    <SilkIcon name="contrast" size={14} />
                    <span>기본 테마: Blades CSS (라이트 / 다크)</span>
                  </div>
                  <div className="text-[10.5px] ui-muted">
                    처음 실행 시 OS 다크모드 설정에 맞춰 Blades CSS 라이트/다크가 자동 선택됩니다.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    className={`win98-btn-compact ${uiTheme === "blades-light" ? "is-active win98-btn-primary" : ""}`}
                    onClick={() => setUiTheme("blades-light")}
                  >
                    Blades 라이트
                  </button>
                  <button
                    type="button"
                    className={`win98-btn-compact ${uiTheme === "blades-dark" ? "is-active win98-btn-primary" : ""}`}
                    onClick={() => setUiTheme("blades-dark")}
                  >
                    Blades 다크
                  </button>
                </div>
              </div>

              {/* 2-Column Visual Theme Card Gallery */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {UI_THEMES.map((t) => {
                  const selected = uiTheme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setUiTheme(t.id)}
                      className={`win98-plain-btn text-left p-2.5 rounded border transition-all flex flex-col gap-1.5 ${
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
                        <span className="ml-auto text-[10px] font-mono ui-muted">
                          {t.isDark ? "DARK" : "LIGHT"}
                        </span>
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
                <button
                  type="button"
                  className="win98-btn-compact win98-btn-primary"
                  onClick={() => setSettingsOpen(false)}
                >
                  닫기
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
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
                  onClick={async () => {
                    await updateSettings(draft);
                    setSettingsOpen(false);
                  }}
                >
                  저장
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
