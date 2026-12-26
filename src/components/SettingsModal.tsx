import { useEffect, useState } from "react";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon } from "./SilkIcon";

export function SettingsModal() {
  const { settingsOpen, setSettingsOpen, settings, updateSettings } = useEditorStore();
  const [draft, setDraft] = useState(settings);

  useEffect(() => {
    if (settingsOpen) setDraft(settings);
  }, [settingsOpen, settings]);

  if (!settingsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => setSettingsOpen(false)}>
      <div className="window w-full max-w-[460px] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="title-bar">
          <div className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name="cog" size={14} />
            <span>Ren&apos;Py 엔진 연결 설정</span>
          </div>
          <div className="title-bar-controls">
            <button type="button" aria-label="Close" onClick={() => setSettingsOpen(false)} />
          </div>
        </div>

        <div className="window-body p-3 space-y-3 text-[11px]">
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
                  className="w-full h-[22px] px-1 font-mono"
                />
              </label>
              <label className="block space-y-0.5">
                <span>Python 실행 파일 (비워두면 uv run python)</span>
                <input
                  value={draft.python_exe}
                  onChange={(e) => setDraft({ ...draft, python_exe: e.target.value })}
                  placeholder="비워두기 권장"
                  className="w-full h-[22px] px-1 font-mono"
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
                <span>경로</span>
                <input
                  value={draft.sdk_exe_path}
                  onChange={(e) => setDraft({ ...draft, sdk_exe_path: e.target.value })}
                  placeholder="예: C:\renpy-8.6.2-sdk\renpy.exe"
                  className="w-full h-[22px] px-1 font-mono"
                />
              </label>
            </fieldset>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setSettingsOpen(false)}>취소</button>
            <button
              type="button"
              className="default"
              onClick={async () => {
                await updateSettings(draft);
                setSettingsOpen(false);
              }}
            >
              저장
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
