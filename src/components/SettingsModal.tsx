import { useEffect, useState } from "react";
import { X, Zap } from "lucide-react";
import { useEditorStore } from "../store/editorStore";

export function SettingsModal() {
  const { settingsOpen, setSettingsOpen, settings, updateSettings } = useEditorStore();
  const [draft, setDraft] = useState(settings);

  useEffect(() => {
    if (settingsOpen) setDraft(settings);
  }, [settingsOpen, settings]);

  if (!settingsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-studio-border bg-studio-panel shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-studio-border flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Zap className="w-4 h-4 text-amber-400" />
            <span>Ren&apos;Py 엔진 연결 설정</span>
          </div>
          <button
            onClick={() => setSettingsOpen(false)}
            className="p-1 rounded hover:bg-studio-elevated text-studio-muted hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="space-y-2">
            <span className="text-studio-muted font-semibold">실행 엔진 모드</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setDraft({ ...draft, engine_mode: "rust_loader" })}
                className={`p-3 rounded-lg border text-left transition ${
                  draft.engine_mode === "rust_loader"
                    ? "border-amber-400 bg-amber-500/15 text-white"
                    : "border-studio-border bg-studio-bg text-studio-muted"
                }`}
              >
                <div className="font-semibold">Rust 가속 Ren&apos;Py 8.6.2</div>
                <div className="text-[10px] opacity-80 mt-0.5">afternoon917/renpy-rust-loader</div>
              </button>
              <button
                onClick={() => setDraft({ ...draft, engine_mode: "sdk_exe" })}
                className={`p-3 rounded-lg border text-left transition ${
                  draft.engine_mode === "sdk_exe"
                    ? "border-cyan-400 bg-cyan-500/15 text-white"
                    : "border-studio-border bg-studio-bg text-studio-muted"
                }`}
              >
                <div className="font-semibold">일반 Ren&apos;Py SDK</div>
                <div className="text-[10px] opacity-80 mt-0.5">renpy.exe 직접 지정</div>
              </button>
            </div>
          </div>

          {draft.engine_mode === "rust_loader" ? (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-studio-muted">renpy-rust-loader 폴더 경로</span>
                <input
                  value={draft.rust_loader_dir}
                  onChange={(e) => setDraft({ ...draft, rust_loader_dir: e.target.value })}
                  placeholder="예: C:\Dev\renpy-rust-loader"
                  className="w-full px-3 py-2 rounded-lg bg-studio-bg border border-studio-border text-white font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-studio-muted">Python 실행 파일 (비워두면 uv run python 사용)</span>
                <input
                  value={draft.python_exe}
                  onChange={(e) => setDraft({ ...draft, python_exe: e.target.value })}
                  placeholder="비워두기 권장"
                  className="w-full px-3 py-2 rounded-lg bg-studio-bg border border-studio-border text-white font-mono"
                />
              </label>
              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.rust_accel_enabled}
                    onChange={(e) => setDraft({ ...draft, rust_accel_enabled: e.target.checked })}
                    className="rounded accent-amber-400"
                  />
                  <span>Rust SIMD 로딩 가속 활성화 (<code className="text-amber-300">RENPY_RUST_DISABLE=0</code>)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.rpyc_prefetch_enabled}
                    onChange={(e) => setDraft({ ...draft, rpyc_prefetch_enabled: e.target.checked })}
                    className="rounded accent-amber-400"
                  />
                  <span>병렬 .rpyc 프리페치 (<code className="text-amber-300">RENPY_RUST_RPYC_PREFETCH=1</code>)</span>
                </label>
              </div>
            </div>
          ) : (
            <label className="block space-y-1">
              <span className="text-studio-muted">Ren&apos;Py SDK 실행 파일 경로</span>
              <input
                value={draft.sdk_exe_path}
                onChange={(e) => setDraft({ ...draft, sdk_exe_path: e.target.value })}
                placeholder="예: C:\renpy-8.6.2-sdk\renpy.exe"
                className="w-full px-3 py-2 rounded-lg bg-studio-bg border border-studio-border text-white font-mono"
              />
            </label>
          )}
        </div>

        <div className="px-5 py-3 border-t border-studio-border bg-studio-bg/50 flex justify-end gap-2">
          <button
            onClick={() => setSettingsOpen(false)}
            className="px-3.5 py-1.5 rounded-lg text-xs text-studio-muted hover:text-white hover:bg-studio-elevated"
          >
            취소
          </button>
          <button
            onClick={async () => {
              await updateSettings(draft);
              setSettingsOpen(false);
            }}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
