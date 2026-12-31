import { useEffect, useRef, useState } from "react";
import { useFocusTrap } from "../lib/a11y";
import * as api from "../lib/api";
import { useBackdropDismiss } from "../lib/backdropDismiss";
import { confirmAction } from "../lib/confirmDialog";
import { formatFileSize, slugifyBuildName } from "../lib/projectHelpers";
import { useModalHandoff } from "../lib/useModalHandoff";
import { isZipUnverified, zipNotices } from "../lib/zipNotices";
import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { saveDraft, useBench } from "../store/workbench";
import { SilkIcon } from "./SilkIcon";
import { SectionCard } from "./ui/SectionCard";

function formatUpdatedDate(epochSec: number): string {
  if (!epochSec) return "";
  try {
    const d = new Date(epochSec * 1000);
    return d.toLocaleDateString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    return "";
  }
}

export function ProjectHubModal() {
  const {
    projectHubOpen,
    setProjectHubOpen,
    setNewProjectOpen,
    projectIndex,
    managedProjects,
    runtimeCaps,
    refreshManagedProjects,
    openProjectPath,
    openSample,
    importProjectZip,
    deleteManagedProject,
    setStatus,
  } = useEditorStore();
  const announce = useUiOverlayStore((s) => s.announce);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const firstBtnRef = useRef<HTMLButtonElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ title: string; items: string[] } | null>(null);

  const handoff = useModalHandoff(projectHubOpen);

  const backdrop = useBackdropDismiss(() => {
    if (!busy) setProjectHubOpen(false);
  });

  useFocusTrap(dialogRef, projectHubOpen, {
    initialFocusRef: firstBtnRef,
    restoreFocus: true,
    onEscape: () => {
      if (!busy) setProjectHubOpen(false);
    },
  });

  useEffect(() => {
    if (!projectHubOpen) return;
    setError(null);
    setBackupNotice(null);
    void refreshManagedProjects();
  }, [projectHubOpen, refreshManagedProjects]);

  if (!projectHubOpen) return null;

  const isDesktopApp = api.isTauri();

  /** Runs an open/import action; failures stay visible here, a user cancel (null error) does not */
  const runProjectAction = async (action: () => Promise<boolean>): Promise<boolean> => {
    setError(null);
    setBackupNotice(null);
    setBusy(true);
    try {
      const ok = await action();
      if (ok) setProjectHubOpen(false);
      else setError(useEditorStore.getState().lastProjectError);
      return ok;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleOpenZipPick = () => {
    setError(null);
    zipInputRef.current?.click();
  };

  const handleZipSelected = async (file: File | undefined) => {
    if (!file || busy) return;
    if (await runProjectAction(() => importProjectZip(file))) {
      announce(`ZIP 프로젝트 가져옴: ${file.name}`);
    }
  };

  const handleExportProjectZip = async (rootPath: string, name: string) => {
    if (busy) return;
    setError(null);
    setBackupNotice(null);
    setBusy(true);
    try {
      const editorState = useEditorStore.getState();
      if (editorState.projectIndex?.root_path === rootPath && editorState.dirty) {
        const ok = await editorState.saveActiveFile();
        if (!ok || useEditorStore.getState().dirty) {
          setError("미저장 스크립트를 저장하지 못해 ZIP 백업을 중단했습니다.");
          return;
        }
      }
      if (useBench.getState().root === rootPath && useBench.getState().dirty) {
        const ok = await saveDraft();
        if (!ok) {
          setError("미저장 디자인 시안을 저장하지 못해 ZIP 백업을 중단했습니다.");
          return;
        }
      }
      const defaultName = `${slugifyBuildName(name)}-source.zip`;
      const res = await api.exportProjectZipDownload(rootPath, defaultName, false);
      const doneLabel = isZipUnverified(res) ? "ZIP 백업 저장 확인 필요" : "ZIP 백업 완료";
      setStatus(`${doneLabel}: ${res.file_count}개 파일 (${formatFileSize(res.size_bytes)})`);
      announce(`${doneLabel}: ${defaultName}`);
      const items = zipNotices(res);
      if (items.length > 0) setBackupNotice({ title: `${doneLabel} · ${name}`, items });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== "__CANCELLED__") {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (rootPath: string, name: string) => {
    if (busy) return;
    const okConfirm = await confirmAction({
      title: "프로젝트 삭제",
      message: `‘${name}’ 프로젝트를 내장 보관함에서 완전히 삭제할까요?\n(먼저 ZIP 백업을 권장합니다.)`,
      confirmLabel: "삭제",
      cancelLabel: "취소",
      danger: true,
    });
    if (!okConfirm) {
      return;
    }
    setError(null);
    setBusy(true);
    const ok = await deleteManagedProject(rootPath);
    setBusy(false);
    if (!ok) {
      setError(useEditorStore.getState().statusMessage || "프로젝트 삭제에 실패했습니다.");
    } else {
      announce(`프로젝트 삭제됨: ${name}`);
    }
  };

  const handleOpenLocalFolder = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const picked = await api.pickProjectFolder();
      if (picked) await runProjectAction(() => openProjectPath(picked));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-handoff={handoff ? "1" : undefined}
      className="studio-modal-backdrop z-[90] bg-black/45 flex items-center justify-center p-4"
      {...backdrop}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-hub-title"
        className="window w-full max-w-[760px] max-h-[calc(88dvh/var(--ui-css-zoom,1))] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="title-bar shrink-0">
          <div id="project-hub-title" className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name="folder_explore" size={14} />
            <span>프로젝트 보관함 — 내장 저장소 · PC ↔ 태블릿 ZIP 동기화</span>
          </div>
          <div className="title-bar-controls">
            <button
              type="button"
              aria-label="Close"
              disabled={busy}
              onClick={() => setProjectHubOpen(false)}
            />
          </div>
        </div>

        <div className="window-body p-3 flex-1 overflow-y-auto min-h-0 text-[11px] space-y-3">
          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              void handleZipSelected(f);
            }}
          />

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              ref={firstBtnRef}
              type="button"
              disabled={busy}
              className="win98-btn-compact win98-btn-primary"
              onClick={() => {
                setProjectHubOpen(false);
                setNewProjectOpen(true);
              }}
            >
              <SilkIcon name="note_add" size={13} />
              <span>새 프로젝트 만들기</span>
            </button>

            <button
              type="button"
              disabled={busy}
              className="win98-btn-compact"
              onClick={handleOpenZipPick}
            >
              <SilkIcon name="folder_go" size={13} />
              <span>PC 프로젝트 .zip 가져오기</span>
            </button>

            <button
              type="button"
              disabled={busy}
              className="win98-btn-compact"
              onClick={() => {
                if (!busy) void runProjectAction(() => openSample());
              }}
            >
              <SilkIcon name="book_open" size={13} />
              <span>공식 예제(The Question) 열기</span>
            </button>

            {runtimeCaps.can_pick_directory && (
              <button
                type="button"
                disabled={busy}
                className="win98-btn-compact ml-auto"
                onClick={() => void handleOpenLocalFolder()}
              >
                <SilkIcon name="folder" size={13} />
                <span>로컬 폴더 열기…</span>
              </button>
            )}
          </div>

          {!isDesktopApp && (
            <div className="win98-inset px-2.5 py-1.5 text-[10.5px] ui-tip">
              브라우저 미리보기 모드에서는 현재 메모리 세션 프로젝트만 표시됩니다. Android 태블릿 APK 및 Windows 앱에서는 내장 보관함(<code>app_data_dir/projects/</code>)과 ZIP 가져오기/백업이 영구 저장됩니다.
            </div>
          )}

          {runtimeCaps.is_mobile && runtimeCaps.projects_dir && (
            <div className="win98-inset px-2.5 py-1.5 text-[10px] ui-muted font-mono break-all">
              내장 보관함 경로: {runtimeCaps.projects_dir}
            </div>
          )}

          {error && (
            <p role="alert" className="px-2.5 py-1.5 border border-[var(--ui-danger)] text-[var(--ui-danger)] bg-[var(--ui-surface-alt)] rounded-sm">
              {error}
            </p>
          )}

          {backupNotice && (
            <div role="status" className="px-2.5 py-1.5 border border-[var(--ui-warning)] rounded-sm text-[10.5px] space-y-0.5">
              <div className="font-bold text-[var(--ui-warning)]">{backupNotice.title}</div>
              {backupNotice.items.map((item, i) => (
                <div key={i} className="break-all">• {item}</div>
              ))}
            </div>
          )}

          {/* Managed Projects List */}
          <SectionCard title={`내장 보관함 프로젝트 (${managedProjects.length}개)`} icon="folder" bodyClassName="space-y-2">
            {managedProjects.length === 0 ? (
              <div className="win98-inset p-4 space-y-2 text-[11px] leading-relaxed">
                <div className="font-bold text-[var(--ui-text)]">아직 보관함에 저장된 프로젝트가 없습니다</div>
                <ol className="list-decimal list-inside space-y-1 ui-muted">
                  <li>Windows PC의 Ren&apos;Py Studio에서 <b>내보내기 → 소스 ZIP 내보내기</b>로 프로젝트를 압축합니다</li>
                  <li>클라우드 드라이브나 케이블로 태블릿에 옮긴 뒤 위 <b>PC 프로젝트 .zip 가져오기</b>를 누르세요</li>
                  <li>또는 <b>새 프로젝트 만들기</b>로 태블릿에서 바로 시작할 수 있습니다</li>
                </ol>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[360px] overflow-y-auto">
                {managedProjects.map((item) => {
                  const isActive = projectIndex?.root_path === item.root_path;
                  return (
                    <div
                      key={item.root_path}
                      className={`flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-sm border ${
                        isActive
                          ? "border-[var(--ui-accent)] bg-[var(--ui-hover-bg)]"
                          : "border-[var(--ui-border)] bg-[var(--ui-surface-alt)]"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 font-bold text-[12px]">
                          <SilkIcon name="script_code" size={13} />
                          <span className="truncate">{item.name}</span>
                          {isActive && (
                            <span className="ui-status-pill is-info shrink-0">
                              현재 열림
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] ui-muted font-mono flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span>{item.folder_name}</span>
                          <span>스크립트 {item.script_count}</span>
                          <span>이미지 {item.image_count}</span>
                          <span>오디오 {item.audio_count}</span>
                          {item.updated_epoch > 0 && <span>{formatUpdatedDate(item.updated_epoch)}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          className="win98-btn-compact win98-btn-primary"
                          onClick={() => {
                            if (!busy) void runProjectAction(() => openProjectPath(item.root_path));
                          }}
                        >
                          열기
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          className="win98-btn-compact"
                          onClick={() => void handleExportProjectZip(item.root_path, item.name)}
                        >
                          <SilkIcon name="disk" size={12} />
                          <span>ZIP 백업</span>
                        </button>
                        {isDesktopApp && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`${item.name} 삭제`}
                            className="win98-btn-compact"
                            onClick={() => void handleDelete(item.root_path, item.name)}
                          >
                            <SilkIcon name="delete" size={12} />
                            <span>삭제</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>

        <div className="shrink-0 border-t border-[var(--ui-border)] px-3 py-2 flex items-center justify-between gap-2 bg-[var(--ui-surface-alt)] text-[10.5px]">
          <span className="ui-muted">
            {busy ? "처리 중…" : "PC ↔ 태블릿 작업 이동 시 ZIP 내보내기/가져오기를 사용하세요 · Esc: 닫기"}
          </span>
          <button
            type="button"
            disabled={busy}
            className="win98-btn-compact"
            onClick={() => setProjectHubOpen(false)}
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
