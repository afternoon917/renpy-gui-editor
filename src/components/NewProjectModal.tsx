import { useEffect, useMemo, useRef, useState } from "react";
import { isImeComposing, useFocusTrap } from "../lib/a11y";
import * as api from "../lib/api";
import { useBackdropDismiss } from "../lib/backdropDismiss";
import { confirmAction } from "../lib/confirmDialog";
import {
  ACCENT_SWATCHES,
  previewTemplateFiles,
  RESOLUTION_PRESETS,
  slugifyBuildName,
  validateBuildName,
  validateFolderName,
} from "../lib/projectHelpers";
import type { NewProjectOptions } from "../lib/types";
import { useModalHandoff } from "../lib/useModalHandoff";
import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";
import { SectionCard } from "./ui/SectionCard";

const TEMPLATES: {
  id: NewProjectOptions["template"];
  title: string;
  badge?: string;
  desc: string;
}[] = [
  {
    id: "starter",
    title: "비주얼 노벨 스타터",
    badge: "추천",
    desc: "캐릭터 2명, 대사, 2지 선택지 및 분기 라벨이 포함된 바로 실행 가능한 예제 구조입니다.",
  },
  {
    id: "multichapter",
    title: "멀티 챕터 구조",
    desc: "characters.rpy / script.rpy / chapter1.rpy로 분리된 장편 제작용 폴더 구조입니다.",
  },
  {
    id: "blank",
    title: "빈 프로젝트",
    desc: "최소 label start:와 return만 있는 깔끔한 백지 프로젝트입니다.",
  },
];

export function NewProjectModal() {
  const newProjectOpen = useEditorStore((s) => s.newProjectOpen);
  const setNewProjectOpen = useEditorStore((s) => s.setNewProjectOpen);
  const createNewProject = useEditorStore((s) => s.createNewProject);
  const settings = useEditorStore((s) => s.settings);
  const runtimeCaps = useEditorStore((s) => s.runtimeCaps);
  const announce = useUiOverlayStore((s) => s.announce);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const [gameTitle, setGameTitle] = useState("My Visual Novel");
  const [folderName, setFolderName] = useState("my_visual_novel");
  const [buildName, setBuildName] = useState("my_visual_novel");
  const [folderTouched, setFolderTouched] = useState(false);
  const [buildTouched, setBuildTouched] = useState(false);
  const [parentDir, setParentDir] = useState("");
  const [version, setVersion] = useState("1.0");
  const [language, setLanguage] = useState<NewProjectOptions["language"]>("korean");
  const [resPreset, setResPreset] = useState<string>("hd");
  const [width, setWidth] = useState(1280);
  const [height, setHeight] = useState(720);
  const [themeMode, setThemeMode] = useState<"dark" | "light">("dark");
  const [accentColor, setAccentColor] = useState("#3b82f6");
  const [template, setTemplate] = useState<NewProjectOptions["template"]>("starter");
  const [hasSound, setHasSound] = useState(true);
  const [hasMusic, setHasMusic] = useState(true);
  const [hasVoice, setHasVoice] = useState(false);
  const [aboutText, setAboutText] = useState("");
  const [customFontPath, setCustomFontPath] = useState<string | null>(null);
  const [useSdkGenerateGui, setUseSdkGenerateGui] = useState(false);
  const [sdkReady, setSdkReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handoff = useModalHandoff(newProjectOpen);

  const formSnapshot = JSON.stringify([
    gameTitle, folderName, buildName, parentDir, version, language, width, height, themeMode, accentColor,
    template, hasSound, hasMusic, hasVoice, aboutText, customFontPath, useSdkGenerateGui,
  ]);
  const openedSnapshotRef = useRef(formSnapshot);
  useEffect(() => {
    if (newProjectOpen) openedSnapshotRef.current = formSnapshot;
  }, [newProjectOpen]);

  const requestClose = async () => {
    if (busy) return;
    if (formSnapshot !== openedSnapshotRef.current) {
      const ok = await confirmAction({
        title: "작성 중인 새 프로젝트",
        message: "프로젝트를 아직 만들지 않았습니다. 창을 닫을까요?\n(입력한 내용은 앱을 끄기 전까지 이 창에 남아 있습니다.)",
        confirmLabel: "닫기",
        cancelLabel: "계속 작성",
      });
      if (!ok) return;
    }
    setNewProjectOpen(false);
  };
  const backdrop = useBackdropDismiss(() => void requestClose());

  useFocusTrap(dialogRef, newProjectOpen, {
    initialFocusRef: titleInputRef,
    restoreFocus: true,
    onEscape: () => void requestClose(),
  });

  useEffect(() => {
    if (!newProjectOpen) return;
    setError(null);
    setBusy(false);
    void api.inspectExportSdk(null).then((caps) => {
      setSdkReady(caps.can_distribute_desktop);
    });
  }, [newProjectOpen, settings.sdk_exe_path]);

  const folderError = useMemo(() => validateFolderName(folderName), [folderName]);
  const buildError = useMemo(() => validateBuildName(buildName), [buildName]);
  const fileTree = useMemo(() => previewTemplateFiles({ template, language }), [template, language]);

  if (!newProjectOpen) return null;

  const isDesktop = api.isTauri();
  const canPickDir = isDesktop && runtimeCaps.can_pick_directory;

  const onTitleChange = (val: string) => {
    setGameTitle(val);
    const slug = slugifyBuildName(val);
    if (!buildTouched) setBuildName(slug);
    if (!folderTouched) {
      const safeFolder = val
        .trim()
        .replace(/[\\/:*?"<>|]/g, "_")
        .replace(/\.\./g, "_");
      setFolderName(safeFolder || slug);
    }
  };

  const selectResPreset = (id: string) => {
    setResPreset(id);
    const found = RESOLUTION_PRESETS.find((p) => p.id === id);
    if (found && id !== "custom") {
      setWidth(found.width);
      setHeight(found.height);
    }
  };

  const handlePickParent = async () => {
    const picked = await api.pickDirectory("새 프로젝트를 저장할 상위 폴더 선택");
    if (picked) setParentDir(picked);
  };

  const handlePickFont = async () => {
    const picked = await api.pickFontFile();
    if (picked) setCustomFontPath(picked);
  };

  const handleSubmit = async () => {
    if (busy) return;
    if (!gameTitle.trim()) {
      setError("게임 제목을 입력해 주세요.");
      return;
    }
    if (folderError) {
      setError(folderError);
      return;
    }
    if (buildError) {
      setError(buildError);
      return;
    }
    if (canPickDir && !parentDir.trim()) {
      setError("저장 위치(상위 폴더)를 선택해 주세요.");
      return;
    }
    if (width < 320 || width > 7680 || height < 240 || height > 4320) {
      setError("해상도는 320×240 ~ 7680×4320 범위여야 합니다.");
      return;
    }

    setError(null);
    setBusy(true);
    const opts: NewProjectOptions = {
      parent_dir: canPickDir ? parentDir.trim() : runtimeCaps.projects_dir ?? "/browser-projects",
      folder_name: folderName.trim(),
      game_title: gameTitle.trim(),
      build_name: buildName.trim(),
      version: version.trim() || "1.0",
      language,
      resolution_width: Math.round(width),
      resolution_height: Math.round(height),
      theme_mode: themeMode,
      accent_color: accentColor,
      template,
      has_sound: hasSound,
      has_music: hasMusic,
      has_voice: hasVoice,
      about_text: aboutText,
      custom_font_path: canPickDir ? customFontPath : null,
    };
    const ok = await createNewProject(opts, canPickDir && sdkReady && useSdkGenerateGui);
    setBusy(false);
    if (ok) {
      announce(`새 프로젝트 생성됨: ${opts.game_title}`);
      setNewProjectOpen(false);
    } else {
      // null when the user cancelled
      setError(useEditorStore.getState().lastProjectError);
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
        aria-labelledby="new-project-modal-title"
        className="window w-full max-w-[780px] max-h-[calc(90dvh/var(--ui-css-zoom,1))] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (!isImeComposing(e) && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            void handleSubmit();
          }
        }}
      >
        <div className="title-bar shrink-0">
          <div id="new-project-modal-title" className="title-bar-text flex items-center gap-1.5">
            <SilkIcon name="note_add" size={14} />
            <span>새 Ren&apos;Py 프로젝트 만들기</span>
          </div>
          <div className="title-bar-controls">
            <button type="button" aria-label="Close" disabled={busy} onClick={() => void requestClose()} />
          </div>
        </div>

        <div className="window-body p-3 flex-1 overflow-y-auto min-h-0 text-[11px] space-y-3 bg-[var(--ui-canvas-bg)]">
          {!isDesktop && (
            <div className="win98-inset px-2.5 py-1.5 text-[10.5px] ui-tip">
              브라우저 미리보기 모드에서는 메모리 내 가상 프로젝트로 생성됩니다. 실제 폴더 생성·폰트 복사는 Windows 데스크톱 앱(.exe) 또는 Android 태블릿 앱에서 동작합니다
            </div>
          )}
          {runtimeCaps.is_mobile && (
            <div className="win98-inset px-2.5 py-1.5 text-[10.5px] ui-tip">
              Android 태블릿에서는 앱 내장 <b>프로젝트 보관함</b>에 자동 저장됩니다. 작업 완료 후 ZIP으로 백업해 Windows PC로 옮길 수 있습니다
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-3">
            {/* Left column: Basic Info + GUI */}
            <div className="space-y-3 min-w-0">
              <SectionCard title="기본 정보" icon="script_code" bodyClassName="space-y-2">
                <label className="block space-y-0.5">
                  <span className="font-semibold">게임 제목 (config.name)</span>
                  <input
                    ref={titleInputRef}
                    type="text"
                    value={gameTitle}
                    onChange={(e) => onTitleChange(e.target.value)}
                    placeholder="예: 별빛 아카데미"
                    className="w-full h-[26px] px-2"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block space-y-0.5">
                    <span className="font-semibold">폴더 이름</span>
                    <input
                      type="text"
                      value={folderName}
                      onChange={(e) => {
                        setFolderTouched(true);
                        setFolderName(e.target.value);
                      }}
                      className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                    />
                    {folderError && <span className="text-[9.5px] text-[var(--ui-danger)]">{folderError}</span>}
                  </label>

                  <label className="block space-y-0.5">
                    <span className="font-semibold flex items-center justify-between gap-1">
                      <span>빌드 이름 (build.name)</span>
                      <button
                        type="button"
                        onClick={() => {
                          setBuildTouched(true);
                          setBuildName(slugifyBuildName(gameTitle));
                        }}
                        className="win98-plain-btn text-[9.5px] underline text-[var(--ui-accent)]"
                      >
                        자동 변환
                      </button>
                    </span>
                    <input
                      type="text"
                      value={buildName}
                      onChange={(e) => {
                        setBuildTouched(true);
                        setBuildName(e.target.value);
                      }}
                      placeholder="ASCII 영문·숫자·_"
                      className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                    />
                    {buildError ? (
                      <span className="text-[9.5px] text-[var(--ui-danger)]">{buildError}</span>
                    ) : (
                      <span className="text-[9.5px] ui-muted">실행 파일·배포판 이름으로 사용</span>
                    )}
                  </label>
                </div>

                {canPickDir && (
                  <label className="block space-y-0.5">
                    <span className="font-semibold">저장 위치 (상위 폴더)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={parentDir}
                        onChange={(e) => setParentDir(e.target.value)}
                        placeholder="예: C:\Users\user\RenPyProjects"
                        className="flex-1 min-w-0 h-[24px] px-1.5 font-mono text-[10.5px]"
                      />
                      <button type="button" className="win98-btn-compact shrink-0" onClick={() => void handlePickParent()}>
                        <SilkIcon name="folder" size={12} /> 찾아보기
                      </button>
                    </div>
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-0.5">
                    <span className="font-semibold">버전</span>
                    <input
                      type="text"
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                      className="w-full h-[24px] px-1.5 font-mono text-[10.5px]"
                    />
                  </label>

                  <label className="block space-y-0.5">
                    <span className="font-semibold">기본 언어</span>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as NewProjectOptions["language"])}
                      className="w-full h-[24px] px-1 text-[10.5px]"
                    >
                      <option value="korean">한국어 (UI 번역·폰트 가드 포함)</option>
                      <option value="english">English</option>
                      <option value="japanese">日本語</option>
                    </select>
                  </label>
                </div>

                <label className="block space-y-0.5">
                  <span className="font-semibold">제작자 / 게임 소개 (gui.about)</span>
                  <textarea
                    rows={2}
                    value={aboutText}
                    onChange={(e) => setAboutText(e.target.value)}
                    placeholder="예: 기획·시나리오: 홍길동"
                    className="w-full p-1.5 text-[10.5px]"
                  />
                </label>
              </SectionCard>

              <SectionCard title="화면 · GUI · 오디오" icon="color_wheel" bodyClassName="space-y-2">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-1.5 items-end">
                  <label className="block space-y-0.5">
                    <span className="font-semibold">해상도</span>
                    <select
                      value={resPreset}
                      onChange={(e) => selectResPreset(e.target.value)}
                      className="w-full h-[24px] px-1 text-[10.5px]"
                    >
                      {RESOLUTION_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-0.5">
                    <span className="text-[10px] ui-muted">가로</span>
                    <input
                      type="number"
                      min={320}
                      max={7680}
                      value={width}
                      onChange={(e) => {
                        setResPreset("custom");
                        setWidth(Number(e.target.value));
                      }}
                      className="w-[68px] h-[24px] px-1 font-mono text-[10.5px]"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <span className="text-[10px] ui-muted">세로</span>
                    <input
                      type="number"
                      min={240}
                      max={4320}
                      value={height}
                      onChange={(e) => {
                        setResPreset("custom");
                        setHeight(Number(e.target.value));
                      }}
                      className="w-[68px] h-[24px] px-1 font-mono text-[10.5px]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5" role="group" aria-label="기본 메뉴 분위기">
                    <span className="font-semibold">분위기:</span>
                    <div className="ui-segmented">
                      <button
                        type="button"
                        aria-pressed={themeMode === "dark"}
                        onClick={() => setThemeMode("dark")}
                      >
                        다크
                      </button>
                      <button
                        type="button"
                        aria-pressed={themeMode === "light"}
                        onClick={() => setThemeMode("light")}
                      >
                        라이트
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold">강조색:</span>
                    {ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.label}
                        aria-label={`강조색 ${sw.label}`}
                        aria-pressed={accentColor.toLowerCase() === sw.hex}
                        onClick={() => setAccentColor(sw.hex)}
                        style={{ background: sw.hex }}
                        className={`win98-plain-btn w-4 h-4 rounded-sm border ${
                          accentColor.toLowerCase() === sw.hex ? "ring-2 ring-offset-1 ring-[var(--ui-text)] border-white" : "border-black/25"
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="사용자 지정 강조색"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-6 h-5 p-0 border border-[var(--ui-border)] cursor-pointer"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <span className="font-semibold">오디오 믹서:</span>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={hasSound} onChange={(e) => setHasSound(e.target.checked)} />
                    효과음(SFX)
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={hasMusic} onChange={(e) => setHasMusic(e.target.checked)} />
                    배경음(BGM)
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={hasVoice} onChange={(e) => setHasVoice(e.target.checked)} />
                    보이스
                  </label>
                </div>

                {canPickDir && (
                  <div className="space-y-1 pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold shrink-0">커스텀 폰트:</span>
                      <span className="flex-1 truncate font-mono text-[10px] ui-muted">
                        {customFontPath ??
                          (language === "korean" || language === "japanese"
                            ? "미지정 (SDK 내장 SourceHanSansLite.ttf 자동 사용)"
                            : "기본값 (DejaVuSans.ttf)")}
                      </span>
                      <button type="button" className="win98-btn-compact !min-h-[22px]" onClick={() => void handlePickFont()}>
                        선택
                      </button>
                      {customFontPath && (
                        <button
                          type="button"
                          className="win98-btn-compact !min-h-[22px]"
                          onClick={() => setCustomFontPath(null)}
                        >
                          해제
                        </button>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-[10.5px]">
                      <input
                        type="checkbox"
                        disabled={!sdkReady}
                        checked={sdkReady && useSdkGenerateGui}
                        onChange={(e) => setUseSdkGenerateGui(e.target.checked)}
                      />
                      <span className={sdkReady ? "" : "opacity-60"}>
                        생성 후 Ren&apos;Py SDK GUI 이미지 재생성(generate_gui) 실행
                        {!sdkReady && " — 공식 SDK 미감지"}
                      </span>
                    </label>
                  </div>
                )}

                {language === "korean" && !customFontPath && (
                  <p className="text-[10px] ui-muted leading-snug">
                    한국어 선택 시 <code>game/tl/None/</code> 기본 UI 번역과 <code>SourceHanSansLite.ttf</code> 자동 로드가 포함됩니다
                  </p>
                )}
              </SectionCard>
            </div>

            {/* Right column: Template selector + Preview file tree */}
            <div className="space-y-3 min-w-0 flex flex-col">
              <SectionCard title="시작 템플릿" icon="layout" bodyClassName="space-y-2">
                <div role="radiogroup" aria-label="프로젝트 템플릿" className="space-y-1.5">
                  {TEMPLATES.map((tpl) => {
                    const selected = template === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setTemplate(tpl.id)}
                        className={`win98-plain-btn w-full text-left p-2 rounded-sm border transition-colors ${
                          selected
                            ? "border-[var(--ui-accent)] bg-[var(--ui-hover-bg)]"
                            : "border-[var(--ui-border)] bg-[var(--ui-surface-alt)] hover:bg-[var(--ui-hover-bg)]"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold text-[11px]">
                          <span>{selected ? "●" : "○"}</span>
                          <span>{tpl.title}</span>
                          {tpl.badge && (
                            <span className="px-1 py-0 text-[9px] rounded-sm bg-[var(--ui-accent)] text-[var(--ui-accent-text)]">
                              {tpl.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] ui-muted mt-0.5 leading-snug">{tpl.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </SectionCard>

              <SectionCard title="생성될 파일 구조" icon="folder_explore" className="flex-1 min-h-0 flex flex-col" bodyClassName="space-y-1.5 flex-1 min-h-0">
                <div className="win98-inset p-2 font-mono text-[10px] space-y-0.5 leading-relaxed">
                  <div className="font-bold text-[var(--ui-accent)]">{folderName || "my_project"}/</div>
                  {fileTree.map((p) => (
                    <div key={p} className="pl-3 truncate">
                      {p}
                    </div>
                  ))}
                </div>
                <p className="text-[9.5px] ui-muted leading-snug">
                  샘플(<em>The Question</em>) 배경 일러스트는 복사하지 않으며 지정한 단색 테마 배경으로 시작합니다
                </p>
              </SectionCard>
            </div>
          </div>

          {error && (
            <p role="alert" className="px-2.5 py-1.5 border border-[var(--ui-danger)] text-[var(--ui-danger)] bg-[var(--ui-surface-alt)] rounded-sm">
              {error}
            </p>
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--ui-border)] px-3 py-2 flex items-center justify-between gap-2 bg-[var(--ui-surface-alt)] text-[10.5px]">
          <span className="ui-muted">Ctrl+Enter: 즉시 생성 · Esc: 닫기</span>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={busy} className="win98-btn-compact" onClick={() => setNewProjectOpen(false)}>
              취소
            </button>
            <button
              type="button"
              disabled={busy || Boolean(folderError) || Boolean(buildError)}
              className="win98-btn-compact win98-btn-primary"
              onClick={() => void handleSubmit()}
            >
              {busy ? "생성 중…" : "프로젝트 생성"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
