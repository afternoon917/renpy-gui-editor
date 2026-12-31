import { useEffect, useMemo, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing, useFocusTrap } from "../lib/a11y";
import * as api from "../lib/api";
import { useBackdropDismiss } from "../lib/backdropDismiss";
import { confirmAction } from "../lib/confirmDialog";
import {
  defaultExportDestination,
  formatFileSize,
  slugifyBuildName,
  validateBuildName,
} from "../lib/projectHelpers";
import type {
  ExportModalTab,
  ProjectBuildConfig,
  SdkExportCapabilities,
  ZipExportResult,
} from "../lib/types";
import { useModalHandoff } from "../lib/useModalHandoff";
import { isZipUnverified, zipNotices } from "../lib/zipNotices";
import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { saveDraft, useBench } from "../store/workbench";
import { SilkIcon } from "./SilkIcon";
import { SectionCard } from "./ui/SectionCard";

const DESKTOP_TARGETS = [
  { id: "pc", label: "Windows + Linux (pc)", desc: "표준 PC 통합 .zip (권장)" },
  { id: "win", label: "Windows 전용 (win)", desc: "Windows .exe 배포 .zip" },
  { id: "mac", label: "macOS (mac)", desc: "macOS .app 포함 .zip" },
  { id: "linux", label: "Linux (linux)", desc: "Linux .tar.bz2" },
  { id: "markets", label: "Steam / itch.io (markets)", desc: "마켓 업로드용 경량 .zip" },
] as const;

export function ExportGameModal() {
  const {
    projectIndex,
    exportModalOpen,
    exportModalTab,
    setExportModalOpen,
    setExportModalTab,
    settings,
    runtimeCaps,
    updateSettings,
    running,
    exportRunning,
    exportArtifacts,
    exportLastResult,
    logs,
    startExportBuild,
    stopGame,
    clearExportResult,
    reloadConfigFilesIfOpen,
    setStatus,
  } = useEditorStore();
  const announce = useUiOverlayStore((s) => s.announce);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const logBoxRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<ExportModalTab, HTMLButtonElement | null>>({
    sdk: null,
    metadata: null,
    zip: null,
  });

  const [sdkCaps, setSdkCaps] = useState<SdkExportCapabilities | null>(null);
  const [sdkOverride, setSdkOverride] = useState("");
  const [config, setConfig] = useState<ProjectBuildConfig | null>(null);
  const [configDraft, setConfigDraft] = useState<ProjectBuildConfig | null>(null);
  const [configBusy, setConfigBusy] = useState(false);
  const [configMsg, setConfigMsg] = useState<string | null>(null);
  const [configErr, setConfigErr] = useState<string | null>(null);

  const [packages, setPackages] = useState<string[]>(["pc"]);
  const [buildWeb, setBuildWeb] = useState(false);
  const [buildAndroid, setBuildAndroid] = useState(false);
  const [androidBundle, setAndroidBundle] = useState(false);
  const [autoSave, setAutoSave] = useState(true);
  const [runLintFirst, setRunLintFirst] = useState(false);
  const [runAddFrom, setRunAddFrom] = useState(false);
  const [noArchive, setNoArchive] = useState(false);
  const [noUpdate, setNoUpdate] = useState(true);
  const [destinationDir, setDestinationDir] = useState("");
  const [exportErr, setExportErr] = useState<string | null>(null);
  // Log ids of the current build: [start, end). null start = nothing built yet.
  const [logRange, setLogRange] = useState<{ start: number; end: number | null } | null>(null);

  const [includeRpyc, setIncludeRpyc] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipErr, setZipErr] = useState<string | null>(null);
  const [zipResult, setZipResult] = useState<ZipExportResult | null>(null);

  const initialFocusTargetRef = useRef<HTMLElement | null>(null);
  initialFocusTargetRef.current = tabRefs.current[exportModalTab];

  const handoff = useModalHandoff(exportModalOpen);

  const requestClose = async () => {
    if (exportRunning || zipBusy) return;
    if (config && configDraft && JSON.stringify(configDraft) !== JSON.stringify(config)) {
      const ok = await confirmAction({
        title: "저장하지 않은 프로젝트 설정",
        message: "프로젝트 설정(options.rpy)의 변경 사항을 저장하지 않고 창을 닫을까요?",
        confirmLabel: "버리고 닫기",
        cancelLabel: "계속 편집",
        danger: true,
      });
      if (!ok) return;
    }
    setExportModalOpen(false);
  };
  const backdrop = useBackdropDismiss(() => void requestClose());

  useFocusTrap(dialogRef, exportModalOpen, {
    initialFocusRef: initialFocusTargetRef,
    restoreFocus: true,
    onEscape: () => void requestClose(),
  });

  const lastProjectRootRef = useRef<string | null>(null);

  const refreshSdk = async (overridePath?: string) => {
    const caps = await api.inspectExportSdk(overridePath ?? (sdkOverride || null));
    setSdkCaps(caps);
    if (!caps.has_web_support) setBuildWeb(false);
    if (!caps.has_android_support) setBuildAndroid(false);
  };

  useEffect(() => {
    if (!exportModalOpen || !projectIndex) return;
    let stale = false;
    const switchedProject = lastProjectRootRef.current !== projectIndex.root_path;
    lastProjectRootRef.current = projectIndex.root_path;
    setExportErr(null);
    setConfigErr(null);
    setConfigMsg(null);
    setZipErr(null);
    setConfig(null);
    setConfigDraft(null);
    if (switchedProject) {
      setDestinationDir("");
      setZipResult(null);
      setLogRange(null);
    }
    const initialSdk = settings.sdk_exe_path || "";
    setSdkOverride(initialSdk);
    void api.inspectExportSdk(initialSdk || null).then((caps) => {
      setSdkCaps(caps);
      if (!caps.has_web_support) setBuildWeb(false);
      if (!caps.has_android_support) setBuildAndroid(false);
    });
    void api
      .readProjectBuildConfig(projectIndex.root_path)
      .then((cfg) => {
        if (stale) return;
        setConfig(cfg);
        setConfigDraft(cfg);
        setDestinationDir((prev) =>
          !switchedProject && prev.trim()
            ? prev
            : defaultExportDestination(projectIndex.root_path, cfg.build_name, cfg.version),
        );
        if (!cfg.has_android_config) setBuildAndroid(false);
      })
      .catch((e) => {
        if (!stale) setConfigErr(`프로젝트 설정을 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
      });
    return () => {
      stale = true;
    };
  }, [exportModalOpen, projectIndex?.root_path]);

  // A game or lint run after the build must not leak into the build log.
  useEffect(() => {
    if (!running || exportRunning) return;
    const end = useEditorStore.getState().nextLogId;
    setLogRange((r) => (r && r.end === null ? { ...r, end } : r));
  }, [running, exportRunning]);

  const exportLogs = useMemo(
    () =>
      logRange
        ? logs.filter((l) => l.id >= logRange.start && (logRange.end === null || l.id < logRange.end))
        : [],
    [logs, logRange],
  );

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [exportLogs.length]);

  const buildNameError = useMemo(
    () => (configDraft ? validateBuildName(configDraft.build_name) : null),
    [configDraft?.build_name],
  );

  if (!exportModalOpen) return null;

  const isDesktop = api.isTauri() && runtimeCaps.can_pick_directory;
  const canOpenExplorer = api.isTauri() && runtimeCaps.can_open_explorer;
  const canWeb = Boolean(sdkCaps?.can_distribute_desktop && sdkCaps.has_web_support);
  const canAndroid = Boolean(
    sdkCaps?.can_distribute_desktop && sdkCaps.has_android_support && config?.has_android_config,
  );
  const androidDisabledReason = !sdkCaps?.can_distribute_desktop
    ? "공식 Ren'Py SDK 필요"
    : !sdkCaps.has_android_support
      ? "Ren'Py 런처에서 Android(RAPT) 설치 필요"
      : !config?.has_android_config
        ? "프로젝트에 android.json 설정 필요"
        : "";

  const tabs: { id: ExportModalTab; label: string; icon: "folder_go" | "cog" | "disk" }[] = [
    { id: "sdk", label: "게임 배포판 빌드 (SDK)", icon: "folder_go" },
    { id: "metadata", label: "프로젝트 설정 (options.rpy)", icon: "cog" },
    { id: "zip", label: "소스 ZIP 내보내기", icon: "disk" },
  ];

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (isImeComposing(e)) return;
    const nextIdx = computeRovingIndex(idx, tabs.length, e.key, { orientation: "horizontal", wrap: true });
    if (nextIdx !== null) {
      e.preventDefault();
      const next = tabs[nextIdx].id;
      setExportModalTab(next);
      window.setTimeout(() => tabRefs.current[next]?.focus(), 0);
    }
  };

  const togglePackage = (id: string) => {
    setPackages((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handlePickSdk = async () => {
    const picked = await api.pickSdkPath();
    if (!picked) return;
    setSdkOverride(picked);
    try {
      await updateSettings({ ...settings, sdk_exe_path: picked });
    } catch {
      // still inspect override path
    }
    await refreshSdk(picked);
  };

  const handlePickDestination = async () => {
    const picked = await api.pickDirectory("배포판 결과물을 저장할 폴더 선택");
    if (picked) setDestinationDir(picked);
  };

  const handleStartBuild = async () => {
    if (!projectIndex) return;
    setExportErr(null);
    if (packages.length === 0 && !buildWeb && !buildAndroid) {
      setExportErr("최소 1개 이상의 빌드 타겟을 선택해 주세요.");
      return;
    }
    if (!destinationDir.trim()) {
      setExportErr("출력 폴더 경로를 지정해 주세요.");
      return;
    }
    if (running) {
      const ok = await confirmAction({
        title: "실행 중인 게임 종료",
        message: "실행 중인 게임(또는 문법 검사)을 종료하고 배포판 빌드를 시작할까요?",
        confirmLabel: "종료하고 빌드",
        cancelLabel: "취소",
        danger: true,
      });
      if (!ok) return;
    }
    clearExportResult();
    setLogRange({ start: useEditorStore.getState().nextLogId, end: null });
    const ok = await startExportBuild(
      {
        project_root: projectIndex.root_path,
        destination_dir: destinationDir.trim(),
        sdk_path_override: sdkOverride.trim() || null,
        packages,
        build_web: buildWeb,
        build_android: buildAndroid,
        android_bundle: androidBundle,
        run_lint_first: runLintFirst,
        run_add_from: runAddFrom,
        no_archive: noArchive,
        no_update: noUpdate,
      },
      autoSave,
    );
    if (!ok) {
      setExportErr(useEditorStore.getState().statusMessage || "내보내기 빌드를 시작할 수 없습니다.");
    }
  };

  const handleSaveConfig = async () => {
    if (!projectIndex || !configDraft) return;
    if (buildNameError) {
      setConfigErr(buildNameError);
      return;
    }
    setConfigBusy(true);
    setConfigErr(null);
    setConfigMsg(null);
    try {
      const targets = ["options.rpy", "gui.rpy"];
      const editor = useEditorStore.getState();
      const wasDirty = editor.dirty && targets.includes(editor.activeFile ?? "");
      if (!(await editor.ensureTargetsClean(targets))) {
        setConfigErr("편집 중인 스크립트를 저장하지 않아 설정 저장을 중단했습니다.");
        return;
      }
      let next = configDraft;
      if (wasDirty && config) {
        // The form predates the script just saved: keep only what was changed in the form.
        const fresh = await api.readProjectBuildConfig(projectIndex.root_path);
        const edited = Object.entries(configDraft).filter(
          ([key, value]) => value !== config[key as keyof ProjectBuildConfig],
        );
        next = { ...fresh, ...Object.fromEntries(edited) };
      }
      const saved = await api.saveProjectBuildConfig(projectIndex.root_path, next);
      if (useEditorStore.getState().projectIndex?.root_path !== projectIndex.root_path) return;
      setConfig(saved);
      setConfigDraft(saved);
      setDestinationDir(defaultExportDestination(projectIndex.root_path, saved.build_name, saved.version));
      await reloadConfigFilesIfOpen();
      setConfigMsg("options.rpy 및 gui.rpy 설정이 저장되었습니다.");
      announce("프로젝트 설정이 저장되었습니다");
    } catch (e) {
      setConfigErr(String(e));
    } finally {
      setConfigBusy(false);
    }
  };

  const handleExportZip = async () => {
    if (!projectIndex) return;
    setZipErr(null);
    setZipResult(null);
    setZipBusy(true);
    try {
      const editorState = useEditorStore.getState();
      if (editorState.dirty) {
        const ok = await editorState.saveActiveFile();
        if (!ok || useEditorStore.getState().dirty) {
          setZipErr("미저장 스크립트를 저장하지 못해 ZIP 내보내기를 중단했습니다.");
          return;
        }
      }
      if (useBench.getState().dirty && useBench.getState().root === projectIndex.root_path) {
        const ok = await saveDraft();
        if (!ok) {
          setZipErr("미저장 디자인 시안을 저장하지 못해 ZIP 내보내기를 중단했습니다.");
          return;
        }
      }
      const baseName = slugifyBuildName(config?.build_name || projectIndex.name);
      const ver = (config?.version || "1.0").trim().replace(/[^\w.-]/g, "_") || "1.0";
      const defaultName = `${baseName}-${ver}-source.zip`;
      const res = await api.exportProjectZipDownload(projectIndex.root_path, defaultName, includeRpyc);
      setZipResult(res);
      const unverified = isZipUnverified(res);
      setStatus(
        `${unverified ? "소스 ZIP 저장 확인 필요" : "소스 ZIP 생성 완료"}: ${res.file_count}개 파일 (${formatFileSize(res.size_bytes)})`,
      );
      announce(unverified ? "소스 ZIP이 저장되었는지 확인해 주세요" : "프로젝트 소스 ZIP 내보내기 완료");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== "__CANCELLED__") {
        setZipErr(msg);
      }
    } finally {
      setZipBusy(false);
    }
  };

  const openFolder = (path: string, onError: (msg: string) => void) => {
    void api.openPathInExplorer(path).catch((e) => {
      onError(`폴더를 열지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
    });
  };
  const zipUnverified = zipResult ? isZipUnverified(zipResult) : false;
  const zipNoticeItems = zipResult ? zipNotices(zipResult) : [];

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
        aria-labelledby="export-modal-title"
        className="window w-full max-w-[760px] max-h-[calc(90dvh/var(--ui-css-zoom,1))] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="title-bar shrink-0">
          <div id="export-modal-title" className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name="folder_go" size={14} />
            <span>게임으로 내보내기 · 프로젝트 설정 — {projectIndex?.name ?? "프로젝트 없음"}</span>
          </div>
          <div className="title-bar-controls">
            <button
              type="button"
              aria-label="Close"
              disabled={exportRunning || zipBusy}
              onClick={() => void requestClose()}
            />
          </div>
        </div>

        <div className="window-body p-3 space-y-3 text-[11px] flex-1 overflow-y-auto min-h-0">
          <div role="tablist" aria-label="내보내기 및 설정 탭" className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[var(--ui-border)]">
            {tabs.map((t, idx) => (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                id={`export-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={exportModalTab === t.id}
                aria-controls={`export-panel-${t.id}`}
                tabIndex={exportModalTab === t.id ? 0 : -1}
                onClick={() => setExportModalTab(t.id)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
                className={`win98-btn-compact ${exportModalTab === t.id ? "is-active" : ""}`}
              >
                <SilkIcon name={t.icon} size={13} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          {!projectIndex && (
            <p className="ui-muted p-4 text-center">먼저 프로젝트를 열거나 새 프로젝트를 만들어 주세요.</p>
          )}

          {/* TAB 1: SDK Distribution Build */}
          {projectIndex && exportModalTab === "sdk" && (
            <div id="export-panel-sdk" role="tabpanel" aria-labelledby="export-tab-sdk" className="space-y-3">
              {runtimeCaps.is_mobile && (
                <div className="win98-inset px-2.5 py-2 text-[10.5px] ui-tip space-y-1">
                  <div className="font-bold">PC 전용 기능 안내</div>
                  <p>
                    Android 태블릿에서는 공식 Ren&apos;Py SDK 배포판 빌드를 실행할 수 없습니다. <b>소스 ZIP 내보내기</b> 탭에서 백업한 뒤 Windows PC에서 빌드해 주세요.
                  </p>
                  <button
                    type="button"
                    className="win98-btn-compact win98-btn-primary !min-h-[22px] text-[10px]"
                    onClick={() => setExportModalTab("zip")}
                  >
                    소스 ZIP 내보내기로 이동
                  </button>
                </div>
              )}
              {/* Metadata summary & warnings */}
              {config && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 win98-inset text-[10.5px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span><b>제목:</b> {config.game_title}</span>
                    <span><b>build.name:</b> <code>{config.build_name}</code></span>
                    <span><b>버전:</b> <code>{config.version}</code></span>
                    <span><b>해상도:</b> {config.resolution_width}×{config.resolution_height}</span>
                  </div>
                  <button
                    type="button"
                    className="win98-btn-compact !min-h-[20px] text-[10px]"
                    onClick={() => setExportModalTab("metadata")}
                  >
                    설정 수정
                  </button>
                </div>
              )}

              {config && config.validation_warnings.length > 0 && (
                <div className="px-2.5 py-1.5 border border-[var(--ui-warning)] rounded-sm text-[10.5px] space-y-0.5">
                  <div className="font-bold text-[var(--ui-warning)]">빌드 전 확인 권장</div>
                  {config.validation_warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {/* SDK Detection */}
              <SectionCard title="배포용 Ren'Py SDK 상태" icon="cog" bodyClassName="p-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                  <span className={`ui-status-pill ${sdkCaps?.can_distribute_desktop ? "is-ok" : "is-neutral"}`}>
                    데스크톱 {sdkCaps?.can_distribute_desktop ? "준비됨" : "미감지"}
                  </span>
                  <span className={`ui-status-pill ${sdkCaps?.has_web_support ? "is-ok" : "is-neutral"}`}>
                    Web(HTML5) {sdkCaps?.has_web_support ? "준비됨" : "미설치"}
                  </span>
                  <span
                    className={`ui-status-pill ${
                      sdkCaps?.has_android_support && config?.has_android_config ? "is-ok" : "is-neutral"
                    }`}
                  >
                    Android {sdkCaps?.has_android_support && config?.has_android_config ? "준비됨" : "미준비"}
                  </span>
                </div>
                <p className="text-[10.5px] ui-muted leading-snug">{sdkCaps?.summary ?? "SDK 상태 확인 중…"}</p>
                {isDesktop && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={sdkOverride}
                      onChange={(e) => setSdkOverride(e.target.value)}
                      placeholder="예: C:\renpy-8.6.2-sdk"
                      aria-label="배포용 Ren'Py SDK 경로"
                      className="flex-1 min-w-0 h-[24px] px-1.5 font-mono text-[10.5px]"
                    />
                    <button type="button" className="win98-btn-compact shrink-0" onClick={() => void handlePickSdk()}>
                      <SilkIcon name="folder" size={12} /> SDK 선택
                    </button>
                    <button type="button" className="win98-btn-compact shrink-0" onClick={() => void refreshSdk()}>
                      다시 확인
                    </button>
                  </div>
                )}
              </SectionCard>

              {/* Platform Targets */}
              <SectionCard title="배포 타겟 선택" icon="layout" bodyClassName="p-2.5 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {DESKTOP_TARGETS.map((tgt) => {
                    const checked = packages.includes(tgt.id);
                    return (
                      <label
                        key={tgt.id}
                        className={`flex items-start gap-1.5 p-1.5 rounded-sm border cursor-pointer ${
                          checked
                            ? "border-[var(--ui-accent)] bg-[var(--ui-hover-bg)]"
                            : "border-[var(--ui-border)] bg-[var(--ui-inset-bg)]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!sdkCaps?.can_distribute_desktop}
                          onChange={() => togglePackage(tgt.id)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0">
                          <span className="block font-bold text-[10.5px]">{tgt.label}</span>
                          <span className="block text-[9.5px] ui-muted">{tgt.desc}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Web & Android conditional targets */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-[var(--ui-border)]">
                  <label
                    className={`flex items-start gap-1.5 p-1.5 rounded-sm border ${
                      canWeb ? "cursor-pointer" : "opacity-65 cursor-not-allowed"
                    } ${buildWeb ? "border-[var(--ui-accent)] bg-[var(--ui-hover-bg)]" : "border-[var(--ui-border)] bg-[var(--ui-inset-bg)]"}`}
                  >
                    <input
                      type="checkbox"
                      checked={buildWeb}
                      disabled={!canWeb}
                      onChange={(e) => setBuildWeb(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block font-bold text-[10.5px]">웹 (HTML5 · launcher web_build)</span>
                      <span className="block text-[9.5px] ui-muted">
                        {canWeb
                          ? "브라우저 실행용 HTML5 빌드 생성"
                          : !sdkCaps?.can_distribute_desktop
                            ? "공식 Ren'Py SDK 필요"
                            : "Ren'Py 런처에서 웹 지원 다운로드 필요 (<SDK>/web/)"}
                      </span>
                    </span>
                  </label>

                  <div
                    className={`p-1.5 rounded-sm border space-y-1 ${
                      canAndroid ? "" : "opacity-65"
                    } ${buildAndroid ? "border-[var(--ui-accent)] bg-[var(--ui-hover-bg)]" : "border-[var(--ui-border)] bg-[var(--ui-inset-bg)]"}`}
                  >
                    <label className={`flex items-start gap-1.5 ${canAndroid ? "cursor-pointer" : "cursor-not-allowed"}`}>
                      <input
                        type="checkbox"
                        checked={buildAndroid}
                        disabled={!canAndroid}
                        onChange={(e) => setBuildAndroid(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="block font-bold text-[10.5px]">Android (APK / AAB)</span>
                        <span className="block text-[9.5px] ui-muted">
                          {canAndroid ? "launcher android_build 실행" : androidDisabledReason}
                        </span>
                      </span>
                    </label>
                    {canAndroid && buildAndroid && (
                      <div className="pl-5 flex items-center gap-3 text-[10px]">
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="radio"
                            name="android-fmt"
                            checked={!androidBundle}
                            onChange={() => setAndroidBundle(false)}
                          />
                          APK
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="radio"
                            name="android-fmt"
                            checked={androidBundle}
                            onChange={() => setAndroidBundle(true)}
                          />
                          AAB (Play 스토어)
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              </SectionCard>

              {/* Build options & Output path */}
              <SectionCard title="사전 점검 및 출력 위치" icon="folder_go" bodyClassName="p-2.5 space-y-2">
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10.5px]">
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={autoSave} onChange={(e) => setAutoSave(e.target.checked)} />
                    빌드 전 자동 저장
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={runLintFirst} onChange={(e) => setRunLintFirst(e.target.checked)} />
                    Lint 문법 검사 먼저 실행
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={runAddFrom} onChange={(e) => setRunAddFrom(e.target.checked)} />
                    call ... from 자동 부여 (add_from)
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={noArchive} onChange={(e) => setNoArchive(e.target.checked)} />
                    .rpa 아카이브 생략
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={noUpdate} onChange={(e) => setNoUpdate(e.target.checked)} />
                    업데이터 파일 제외
                  </label>
                </div>

                <label className="block space-y-0.5">
                  <span className="font-semibold">출력 폴더 (--destination)</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={destinationDir}
                      onChange={(e) => setDestinationDir(e.target.value)}
                      className="flex-1 min-w-0 h-[24px] px-1.5 font-mono text-[10.5px]"
                    />
                    {isDesktop && (
                      <button type="button" className="win98-btn-compact shrink-0" onClick={() => void handlePickDestination()}>
                        <SilkIcon name="folder" size={12} /> 찾아보기
                      </button>
                    )}
                  </div>
                </label>
                {buildWeb && (
                  <p className="text-[10px] ui-muted leading-snug">
                    웹 빌드는 이 폴더 안의 전용 하위 폴더(<code>이름-web</code>)에 따로 만들어지며, 다시 빌드하면 그 폴더의 이전 결과를 새로 만듭니다. 그 폴더에 웹 빌드 결과가 아닌 파일이 있으면 지우지 않고 빌드를 중단합니다
                  </p>
                )}
              </SectionCard>

              {exportErr && (
                <p role="alert" className="px-2.5 py-1.5 border border-[var(--ui-danger)] text-[var(--ui-danger)] rounded-sm">
                  {exportErr}
                </p>
              )}

              {/* Live Build Log */}
              {(exportRunning || exportLogs.length > 0 || exportLastResult) && (
                <SectionCard
                  title={`빌드 로그 ${exportRunning ? "(진행 중…)" : ""}`}
                  icon="application_xp_terminal"
                  bodyClassName="p-2 space-y-1.5"
                >
                  <div
                    ref={logBoxRef}
                    role="log"
                    className="win98-inset h-[120px] overflow-y-auto p-1.5 font-mono text-[10px] space-y-0.5"
                  >
                    {exportLogs.length === 0 ? (
                      <div className="ui-muted">출력 대기 중…</div>
                    ) : (
                      exportLogs.map((l) => (
                        <div
                          key={l.id}
                          className={
                            l.stream === "stderr"
                              ? "text-[var(--ui-danger)]"
                              : l.stream === "system"
                                ? "text-[var(--ui-accent)]"
                                : ""
                          }
                        >
                          {l.line}
                        </div>
                      ))
                    )}
                  </div>

                  {exportLastResult && (
                    <div className="space-y-1 pt-1">
                      <div
                        className={`font-bold text-[10.5px] ${
                          exportLastResult.success ? "text-[var(--ui-success)]" : "text-[var(--ui-danger)]"
                        }`}
                      >
                        {exportLastResult.message}
                      </div>
                      {exportArtifacts.length > 0 && (
                        <div className="win98-inset p-1.5 max-h-[96px] overflow-y-auto space-y-0.5 text-[10px] font-mono">
                          {exportArtifacts.map((art) => (
                            <div key={art.path} className="flex items-center justify-between gap-2">
                              <span className="truncate">{art.name}</span>
                              <span className="ui-muted shrink-0">{formatFileSize(art.size_bytes)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {canOpenExplorer && exportLastResult.destination_dir && (
                        <button
                          type="button"
                          className="win98-btn-compact"
                          onClick={() => openFolder(exportLastResult.destination_dir, setExportErr)}
                        >
                          <SilkIcon name="folder_explore" size={12} /> 출력 폴더 열기
                        </button>
                      )}
                    </div>
                  )}
                </SectionCard>
              )}

              <div className="flex items-center justify-end gap-1.5 pt-1">
                {exportRunning ? (
                  <button
                    type="button"
                    className="win98-btn-compact"
                    style={{ background: "var(--ui-danger)", color: "#fff" }}
                    onClick={() => void stopGame()}
                  >
                    <SilkIcon name="control_stop_blue" size={12} /> 빌드 중지
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!sdkCaps?.can_distribute_desktop}
                    className="win98-btn-compact win98-btn-primary"
                    onClick={() => void handleStartBuild()}
                  >
                    <SilkIcon name="folder_go" size={12} /> 배포판 빌드 시작
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Project Settings (options.rpy / gui.rpy) */}
          {projectIndex && exportModalTab === "metadata" && !configDraft && (
            <div id="export-panel-metadata" role="tabpanel" aria-labelledby="export-tab-metadata">
              {configErr ? (
                <p role="alert" className="px-2.5 py-1.5 border border-[var(--ui-danger)] text-[var(--ui-danger)] rounded-sm break-all">
                  {configErr}
                </p>
              ) : (
                <p role="status" className="ui-muted p-4 text-center">프로젝트 설정을 불러오는 중…</p>
              )}
            </div>
          )}
          {projectIndex && exportModalTab === "metadata" && configDraft && (
            <div id="export-panel-metadata" role="tabpanel" aria-labelledby="export-tab-metadata" className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-0.5">
                  <span className="font-semibold">게임 제목 (config.name)</span>
                  <input
                    type="text"
                    value={configDraft.game_title}
                    onChange={(e) => setConfigDraft({ ...configDraft, game_title: e.target.value })}
                    className="w-full h-[24px] px-1.5"
                  />
                </label>

                <label className="block space-y-0.5">
                  <span className="font-semibold flex items-center justify-between gap-1">
                    <span>빌드 이름 (build.name)</span>
                    <button
                      type="button"
                      className="win98-plain-btn text-[9.5px] underline text-[var(--ui-accent)]"
                      onClick={() =>
                        setConfigDraft({ ...configDraft, build_name: slugifyBuildName(configDraft.game_title) })
                      }
                    >
                      자동 변환
                    </button>
                  </span>
                  <input
                    type="text"
                    value={configDraft.build_name}
                    onChange={(e) => setConfigDraft({ ...configDraft, build_name: e.target.value })}
                    className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                  />
                  {buildNameError && <span className="text-[9.5px] text-[var(--ui-danger)]">{buildNameError}</span>}
                </label>

                <label className="block space-y-0.5">
                  <span className="font-semibold">버전 (config.version / build.version)</span>
                  <input
                    type="text"
                    value={configDraft.version}
                    onChange={(e) => setConfigDraft({ ...configDraft, version: e.target.value })}
                    className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                  />
                </label>

                <label className="block space-y-0.5">
                  <span className="font-semibold">세이브 폴더명 (config.save_directory)</span>
                  <input
                    type="text"
                    value={configDraft.save_directory}
                    onChange={(e) => setConfigDraft({ ...configDraft, save_directory: e.target.value })}
                    className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                  />
                </label>

                <label className="block space-y-0.5">
                  <span className="font-semibold">화면 가로 (gui.init width)</span>
                  <input
                    type="number"
                    min={320}
                    max={7680}
                    value={configDraft.resolution_width}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, resolution_width: Number(e.target.value) })
                    }
                    className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                  />
                </label>

                <label className="block space-y-0.5">
                  <span className="font-semibold">화면 세로 (gui.init height)</span>
                  <input
                    type="number"
                    min={240}
                    max={4320}
                    value={configDraft.resolution_height}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, resolution_height: Number(e.target.value) })
                    }
                    className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                  />
                </label>
              </div>

              <label className="block space-y-0.5">
                <span className="font-semibold">게임 소개 / 크레딧 (gui.about)</span>
                <textarea
                  rows={3}
                  value={configDraft.about_text}
                  onChange={(e) => setConfigDraft({ ...configDraft, about_text: e.target.value })}
                  className="w-full p-1.5 text-[10.5px]"
                />
              </label>

              <SectionCard title="오디오 믹서" icon="sound" bodyClassName="p-2.5">
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={configDraft.has_sound}
                      onChange={(e) => setConfigDraft({ ...configDraft, has_sound: e.target.checked })}
                    />
                    효과음 (has_sound)
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={configDraft.has_music}
                      onChange={(e) => setConfigDraft({ ...configDraft, has_music: e.target.checked })}
                    />
                    배경음 (has_music)
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={configDraft.has_voice}
                      onChange={(e) => setConfigDraft({ ...configDraft, has_voice: e.target.checked })}
                    />
                    보이스 (has_voice)
                  </label>
                </div>
              </SectionCard>

              <SectionCard title=".rpa 아카이브 패키징 규칙 (build.classify)" icon="disk" bodyClassName="p-2.5 space-y-1.5">
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={configDraft.archive_images}
                      onChange={(e) => setConfigDraft({ ...configDraft, archive_images: e.target.checked })}
                    />
                    이미지 (.png/.jpg/.webp)
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={configDraft.archive_audio}
                      onChange={(e) => setConfigDraft({ ...configDraft, archive_audio: e.target.checked })}
                    />
                    오디오 (.ogg/.opus/.mp3/.wav)
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={configDraft.archive_scripts}
                      onChange={(e) => setConfigDraft({ ...configDraft, archive_scripts: e.target.checked })}
                    />
                    컴파일된 스크립트 (.rpyc)
                  </label>
                </div>
                <p className="text-[10px] ui-muted">
                  기존 <code className="ui-code-chip">options.rpy</code>의 주석과 사용자 코드는 유지한 채 관리 블록만 안전하게 업데이트합니다
                </p>
              </SectionCard>

              {configErr && <p role="alert" className="text-[var(--ui-danger)]">{configErr}</p>}
              {configMsg && <p role="status" className="text-[var(--ui-success)] font-semibold">{configMsg}</p>}

              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  disabled={configBusy || Boolean(buildNameError)}
                  className="win98-btn-compact win98-btn-primary"
                  onClick={() => void handleSaveConfig()}
                >
                  {configBusy ? "저장 중…" : "프로젝트 설정 저장"}
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: Pure-Rust Source ZIP Export (no SDK needed) */}
          {projectIndex && exportModalTab === "zip" && (
            <div id="export-panel-zip" role="tabpanel" aria-labelledby="export-tab-zip" className="space-y-3">
              <div className="win98-inset p-2.5 space-y-1 text-[10.5px] leading-relaxed">
                <div className="font-bold text-[var(--ui-accent)]">SDK 없이 즉시 프로젝트 소스 ZIP 패키징</div>
                <p className="ui-muted">
                  협업·백업·다른 PC 이동을 위해 불필요한 임시 폴더를 자동으로 제외하고 압축합니다.
                </p>
                <p className="font-mono text-[10px]">
                  자동 제외: <code>.git/</code>, <code>__pycache__/</code>, <code>*.bak</code>, <code>*~</code>, 프로젝트 루트와 <code>game/</code> 바로 아래의 <code>cache/</code>·<code>saves/</code>, 프로젝트 루트의 <code>tmp/</code>
                </p>
                <p>
                  서명 키(<code>*.keystore</code>, <code>*.jks</code>)와 <code>.env</code> 파일은 제외되지 않습니다. 다른 사람에게 보내기 전에 확인하세요.
                </p>
              </div>

              <label className="inline-flex items-center gap-1.5 text-[11px]">
                <input
                  type="checkbox"
                  checked={includeRpyc}
                  onChange={(e) => setIncludeRpyc(e.target.checked)}
                />
                <span>컴파일된 캐시 파일(<code>.rpyc</code> / <code>.rpyb</code>) 포함하기</span>
              </label>

              {zipErr && <p role="alert" className="text-[var(--ui-danger)]">{zipErr}</p>}
              {zipResult && (
                <div
                  role="status"
                  className={`p-2.5 border rounded-sm space-y-1.5 text-[10.5px] ${
                    zipUnverified ? "border-[var(--ui-warning)]" : "border-[var(--ui-success)]"
                  }`}
                >
                  <div className={`font-bold ${zipUnverified ? "text-[var(--ui-warning)]" : "text-[var(--ui-success)]"}`}>
                    {zipUnverified ? "ZIP 저장 확인 필요" : "ZIP 내보내기 완료"} · {zipResult.file_count}개 파일 ({formatFileSize(zipResult.size_bytes)})
                  </div>
                  <div className="font-mono text-[10px] break-all">{zipResult.output_path}</div>
                  {zipNoticeItems.map((item, i) => (
                    <div key={i} className="text-[var(--ui-warning)] break-all">• {item}</div>
                  ))}
                  {canOpenExplorer && (
                    <button
                      type="button"
                      className="win98-btn-compact"
                      onClick={() => openFolder(zipResult.output_path, setZipErr)}
                    >
                      <SilkIcon name="folder_explore" size={12} /> 저장 폴더 열기
                    </button>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={zipBusy}
                  className="win98-btn-compact win98-btn-primary"
                  onClick={() => void handleExportZip()}
                >
                  <SilkIcon name="disk" size={12} /> {zipBusy ? "압축 중…" : "소스 ZIP으로 내보내기…"}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--ui-border)] px-3 py-2 flex items-center justify-between bg-[var(--ui-surface-alt)] text-[10.5px]">
          <span className="ui-muted">Esc: 창 닫기 · 좌우 화살표: 탭 이동</span>
          <button
            type="button"
            disabled={exportRunning || zipBusy}
            className="win98-btn-compact"
            onClick={() => void requestClose()}
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
