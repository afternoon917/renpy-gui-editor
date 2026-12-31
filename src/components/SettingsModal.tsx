import { useEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing, useFocusTrap } from "../lib/a11y";
import { checkEngine } from "../lib/api";
import { useBackdropDismiss } from "../lib/backdropDismiss";
import { confirmAction } from "../lib/confirmDialog";
import {
  ALL_ASSET_DOCK_PANES,
  ASSET_PANE_META,
  type DockNode,
  hasPane,
  listVisiblePanes,
} from "../lib/dockLayout";
import { ASSET_BUILTIN_PRESETS, BUILTIN_PRESETS } from "../lib/dockPresets";
import {
  loadMotionPref,
  type MotionPref,
  resolveSystemReducedMotion,
  saveMotionPref,
  subscribeMotionChange,
} from "../lib/motion";
import {
  getThemeFamilyId,
  resolveSystemPrefersDark,
  THEME_FAMILIES,
  type ThemeColorMode,
} from "../lib/themes";
import { formatScalePct, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_PRESETS } from "../lib/uiScale";
import { useModalHandoff } from "../lib/useModalHandoff";
import { type SettingsTab, useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon } from "./SilkIcon";
import { ThemeThumbnail } from "./ThemeThumbnail";
import { SectionCard } from "./ui/SectionCard";

function LayoutDiagram<P extends string>({ node }: { node: DockNode<P> }) {
  if (node.type !== "split") {
    return <span className="block w-full h-full rounded-[2px] bg-[var(--ui-accent)] opacity-70" />;
  }
  return (
    <span className={`flex gap-0.5 h-full w-full ${node.direction === "column" ? "flex-col" : ""}`}>
      {node.children.map((child, i) => (
        <span key={child.id} style={{ flex: node.sizes[i] }}>
          <LayoutDiagram node={child} />
        </span>
      ))}
    </span>
  );
}

const COLOR_MODES: { id: ThemeColorMode; label: string }[] = [
  { id: "light", label: "라이트" },
  { id: "dark", label: "다크" },
  { id: "system", label: "시스템" },
];

const MOTION_PREFS: { id: MotionPref; label: string }[] = [
  { id: "on", label: "켜기" },
  { id: "reduced", label: "줄이기" },
  { id: "off", label: "끄기" },
];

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
    themeMode,
    setThemeFamily,
    setThemeMode,
  } = useEditorStore();

  const {
    activePresetId,
    customPresets,
    uiScale,
    applyPreset,
    saveCustomPreset,
    deleteCustomPreset,
    setUiScale,
    resetUiScale,
    resetLayout,
    assetDockTree,
    assetActivePresetId,
    applyAssetPreset,
    toggleAssetPane,
    resetAssetLayout,
  } = useLayoutStore();

  const announce = useUiOverlayStore((s) => s.announce);

  const [check, setCheck] = useState("");
  const [draft, setDraft] = useState(settings);
  useEffect(() => setCheck(""), [draft, settingsOpen]);
  const [presetName, setPresetName] = useState("");
  const [layoutTarget, setLayoutTarget] = useState<"editor" | "asset">("editor");
  const [motionPref, setMotionPref] = useState<MotionPref>(() => loadMotionPref());
  const [osReducedMotion, setOsReducedMotion] = useState<boolean>(() => resolveSystemReducedMotion());
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
    theme: null,
    layout: null,
    engine: null,
  });
  const radioRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const motionRadioRefs = useRef<Record<MotionPref, HTMLButtonElement | null>>({
    on: null,
    reduced: null,
    off: null,
  });

  useEffect(() => {
    const sync = () => {
      setMotionPref(loadMotionPref());
      setOsReducedMotion(resolveSystemReducedMotion());
    };
    return subscribeMotionChange(sync);
  }, []);

  useEffect(() => {
    if (settingsOpen) {
      setDraft(settings);
      setLayoutTarget(useEditorStore.getState().activeWorkspace === "gui" ? "asset" : "editor");
    }
  }, [settingsOpen, settings]);

  const effectiveTab: SettingsTab = runtimeCaps.is_mobile && settingsTab === "engine" ? "theme" : settingsTab;
  const visibleAssetPanes = listVisiblePanes(assetDockTree);
  const initialFocusTargetRef = useRef<HTMLElement | null>(null);
  initialFocusTargetRef.current = tabRefs.current[effectiveTab];

  const handoff = useModalHandoff(settingsOpen);

  const requestClose = async () => {
    if (JSON.stringify(draft) !== JSON.stringify(settings)) {
      const ok = await confirmAction({
        title: "저장하지 않은 엔진 설정",
        message: "엔진 연결 설정의 변경 사항을 저장하지 않고 창을 닫을까요?",
        confirmLabel: "버리고 닫기",
        cancelLabel: "계속 편집",
        danger: true,
      });
      if (!ok) return;
    }
    setSettingsOpen(false);
  };
  const backdrop = useBackdropDismiss(() => void requestClose());

  useFocusTrap(dialogRef, settingsOpen, {
    initialFocusRef: initialFocusTargetRef,
    restoreFocus: true,
    onEscape: () => void requestClose(),
  });

  if (!settingsOpen) return null;

  const activeFamily = getThemeFamilyId(uiTheme);
  const previewDark = themeMode === "system" ? resolveSystemPrefersDark() : themeMode === "dark";
  const currentFamilyMeta = THEME_FAMILIES.find((f) => f.id === activeFamily) ?? THEME_FAMILIES[0];

  const tabs: { id: SettingsTab; label: string; icon: "color_wheel" | "layout" | "cog" }[] = [
    { id: "theme", label: "앱 테마", icon: "color_wheel" },
    { id: "layout", label: "작업 공간 배치", icon: "layout" },
    ...(!runtimeCaps.is_mobile ? [{ id: "engine" as const, label: "엔진 연결", icon: "cog" as const }] : []),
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
    const cols =
      e.currentTarget.parentElement &&
      getComputedStyle(e.currentTarget.parentElement).gridTemplateColumns.split(" ").length === 1
        ? 1
        : 2;
    const nextIdx = computeRovingIndex(idx, THEME_FAMILIES.length, e.key, {
      orientation: "grid",
      cols,
      wrap: true,
    });
    if (nextIdx !== null) {
      e.preventDefault();
      const target = THEME_FAMILIES[nextIdx];
      setThemeFamily(target.id);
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
    effectiveTab === "theme"
      ? "앱 테마"
      : effectiveTab === "layout"
        ? "작업 공간 배치와 배율"
        : "Ren'Py 엔진 연결";
  const titleIcon = effectiveTab === "theme" ? "color_wheel" : effectiveTab === "layout" ? "layout" : "cog";

  return (
    <div
      data-handoff={handoff ? "1" : undefined}
      className="studio-modal-backdrop z-[85] bg-black/45 flex items-center justify-center p-4"
      {...backdrop}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="window w-full max-w-[640px] max-h-[calc(88dvh/var(--ui-css-zoom,1))] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (isImeComposing(e)) return;
          if (effectiveTab === "engine" && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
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
            <button type="button" aria-label="Close" onClick={() => void requestClose()} />
          </div>
        </div>

        <div className="window-body p-3 space-y-3 text-[11px] flex-1 overflow-y-auto min-h-0">
          {/* APG Tablist */}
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
                aria-selected={effectiveTab === t.id}
                aria-controls={`settings-panel-${t.id}`}
                tabIndex={effectiveTab === t.id ? 0 : -1}
                className={`win98-btn-compact ${effectiveTab === t.id ? "is-active" : ""}`}
                onClick={() => setSettingsTab(t.id)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
              >
                <SilkIcon name={t.icon} size={13} />
                <span>{t.label}</span>
              </button>
            ))}
            <span className="ml-auto text-[10px] ui-muted hidden sm:inline">
              {effectiveTab === "engine" ? "저장을 눌러 적용" : "자동 저장"}
            </span>
          </div>

          {effectiveTab === "theme" && (
            <div id="settings-panel-theme" role="tabpanel" aria-labelledby="settings-tab-theme" className="space-y-3">
              {/* Shared 3-way color mode switch */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)]">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[11.5px]">화면 모드</span>
                  {!currentFamilyMeta.hasModeToggle && (
                    <span className="text-[10px] ui-muted">Primer·Spectrum 적용</span>
                  )}
                </div>
                <div role="radiogroup" aria-label="화면 모드" className="ui-segmented">
                  {COLOR_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={themeMode === m.id}
                      onClick={() => setThemeMode(m.id)}
                      className={`!min-h-[24px] !px-3 text-[11px] ${
                        themeMode === m.id ? "is-active font-semibold" : ""
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Screen motion preference switch */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--ui-radius-sm)] bg-[var(--ui-card-bg)] border border-[var(--ui-border)]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[11.5px]">화면 움직임</span>
                  {uiTheme === "win98" ? (
                    <span className="text-[10px] ui-muted">'98 테마에서는 움직임이 꺼집니다</span>
                  ) : osReducedMotion && motionPref === "on" ? (
                    <span className="text-[10px] ui-muted">OS 동작 줄이기 설정 우선 적용 중</span>
                  ) : null}
                </div>
                <div role="radiogroup" aria-label="화면 움직임" className="ui-segmented">
                  {MOTION_PREFS.map((m, idx) => {
                    const checked = motionPref === m.id;
                    return (
                      <button
                        key={m.id}
                        ref={(el) => {
                          motionRadioRefs.current[m.id] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={checked ? 0 : -1}
                        onClick={() => saveMotionPref(m.id)}
                        onKeyDown={(e) => {
                          if (isImeComposing(e)) return;
                          const next = computeRovingIndex(idx, MOTION_PREFS.length, e.key, {
                            orientation: "horizontal",
                            wrap: true,
                          });
                          if (next !== null) {
                            e.preventDefault();
                            const target = MOTION_PREFS[next];
                            saveMotionPref(target.id);
                            motionRadioRefs.current[target.id]?.focus();
                          }
                        }}
                        className={`!min-h-[24px] !px-3 text-[11px] ${
                          checked ? "is-active font-semibold" : ""
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5 Renewed Theme Family Cards */}
              <div role="radiogroup" aria-label="앱 테마 목록" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {THEME_FAMILIES.map((f, idx) => {
                  const selected = activeFamily === f.id;
                  const cardDark = f.hasModeToggle ? previewDark : Boolean(f.fixedIsDark);
                  return (
                    <button
                      key={f.id}
                      ref={(el) => {
                        radioRefs.current[f.id] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setThemeFamily(f.id)}
                      onKeyDown={(e) => onThemeRadioKeyDown(e, idx)}
                      className="win98-plain-btn theme-card"
                      title={f.description}
                    >
                      <ThemeThumbnail family={f.id} dark={cardDark} />
                      <span className="min-w-0 text-left">
                        <strong className="block text-[12.5px] leading-tight">{f.name}</strong>
                        <span className="ui-muted text-[10.5px]">
                          {f.badge}
                          {!f.hasModeToggle ? (f.fixedIsDark ? " · 다크" : " · 라이트") : ""}
                        </span>
                      </span>
                      <span className="theme-check" aria-hidden="true">
                        {selected ? "✓" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>

              <details className="ui-muted text-[10.5px]">
                <summary className="cursor-pointer">테마 정보 및 라이선스</summary>
                {THEME_FAMILIES.map((f) => (
                  <p className="mt-1.5" key={f.id}>
                    <b>{f.name}</b> · {f.library} ({f.license}) — {f.description}
                  </p>
                ))}
              </details>
              <div className="flex justify-end pt-1">
                <button type="button" className="win98-btn-compact win98-btn-primary" onClick={() => void requestClose()}>
                  닫기
                </button>
              </div>
            </div>
          )}

          {effectiveTab === "layout" && (
            <div id="settings-panel-layout" role="tabpanel" aria-labelledby="settings-tab-layout" className="space-y-3 bg-[var(--ui-canvas-bg)] -mx-3 -mb-3 p-3">
              {/* UI Scale Controls */}
              <SectionCard title="UI 배율" icon="zoom" bodyClassName="space-y-2">
                <div
                  className="flex items-center gap-2.5"
                  title="단축키: Ctrl + 마우스 휠 (±5%) · Ctrl + + / - / 0"
                >
                  <input
                    type="range"
                    aria-label="UI 배율 슬라이더"
                    min={Math.round(UI_SCALE_MIN * 100)}
                    max={Math.round(UI_SCALE_MAX * 100)}
                    step={5}
                    value={Math.round(uiScale * 100)}
                    onChange={(e) => setUiScale(Number(e.target.value) / 100)}
                    className="flex-1"
                  />
                  <span className="w-[46px] text-right font-mono font-bold text-[12px] text-[var(--ui-accent)] tabular-nums">
                    {formatScalePct(uiScale)}
                  </span>
                  <button
                    type="button"
                    className="win98-btn-compact !min-h-[22px]"
                    title="100% 초기화 (Ctrl+0)"
                    onClick={resetUiScale}
                  >
                    100%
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
                </div>
              </SectionCard>

              {/* Workspace layout target toggle */}
              <div className="flex items-center justify-between gap-2">
                <div role="tablist" aria-label="편집할 배치 대상" className="ui-segmented w-full">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={layoutTarget === "editor"}
                    className="flex-1 !min-h-[24px] text-[11px]"
                    onClick={() => setLayoutTarget("editor")}
                  >
                    시나리오 배치
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={layoutTarget === "asset"}
                    className="flex-1 !min-h-[24px] text-[11px]"
                    onClick={() => setLayoutTarget("asset")}
                  >
                    에셋 배치
                  </button>
                </div>
              </div>

              {layoutTarget === "editor" ? (
                <>
                  {/* Built-in Layout Presets (5 deduplicated, diagram + name only) */}
                  <SectionCard
                    title="레이아웃 프리셋"
                    icon="layout"
                    right={
                      activePresetId === null ? (
                        <span className="ui-status-pill is-info !py-0 !min-h-[18px] text-[10px]">사용자 지정</span>
                      ) : null
                    }
                    bodyClassName="space-y-2"
                  >
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {BUILTIN_PRESETS.map((p) => {
                        const active = activePresetId === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            title={`${p.name} — ${p.description}`}
                            onClick={() => {
                              applyPreset(p.id);
                              announce(`레이아웃 프리셋 적용됨: ${p.name}`);
                            }}
                            className={`win98-plain-btn text-left p-2 rounded-[var(--ui-radius-sm)] flex flex-col gap-1.5 ui-focus-inset ${
                              active
                                ? "bg-[var(--ui-hover-bg)] border-2 border-[var(--ui-accent)]"
                                : "bg-[var(--ui-surface-alt)] border border-[var(--ui-border)] hover:border-[var(--ui-accent)]"
                            }`}
                          >
                            <div className="w-full h-11 p-1 rounded-[2px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border)]">
                              <LayoutDiagram node={p.build()} />
                            </div>
                            <div className="font-semibold text-[11px] text-[var(--ui-text)] flex items-center gap-1 truncate">
                              {active && <SilkIcon name="accept" size={11} />}
                              <span className="truncate">{p.name}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </SectionCard>

                  {/* Custom Presets */}
                  <SectionCard title="내 프리셋" icon="disk" bodyClassName="space-y-2">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={presetName}
                        onChange={(e) => setPresetName(e.target.value)}
                        onKeyDown={(e) => {
                          if (!isImeComposing(e) && e.key === "Enter") {
                            e.preventDefault();
                            handleSavePreset();
                          }
                        }}
                        placeholder="현재 배치 저장 이름…"
                        className="flex-1 min-w-0 h-[24px] px-2"
                      />
                      <button
                        type="button"
                        disabled={!presetName.trim()}
                        onClick={handleSavePreset}
                        className="win98-btn-compact win98-btn-primary shrink-0"
                      >
                        <SilkIcon name="disk" size={12} /> 저장
                      </button>
                    </div>
                    {customPresets.length > 0 && (
                      <div className="space-y-1 max-h-[120px] overflow-y-auto">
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
                                <span className="font-semibold truncate">{cp.name}</span>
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
                                  적용
                                </button>
                                <button
                                  type="button"
                                  aria-label={`${cp.name} 삭제`}
                                  title="삭제"
                                  className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
                                  onClick={() => {
                                    void confirmAction({
                                      title: "배치 삭제",
                                      message: `‘${cp.name}’ 배치를 삭제할까요?`,
                                      confirmLabel: "삭제",
                                      cancelLabel: "취소",
                                      danger: true,
                                    }).then((ok) => {
                                      if (ok) deleteCustomPreset(cp.id);
                                    });
                                  }}
                                >
                                  <SilkIcon name="delete" size={11} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </SectionCard>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      className="win98-btn-compact"
                      title="기본 스튜디오 배치로 초기화"
                      onClick={() => {
                        void confirmAction({
                          title: "기본 레이아웃 복원",
                          message: "기본 화면 배치로 초기화할까요?",
                          confirmLabel: "초기화",
                          cancelLabel: "취소",
                        }).then((ok) => {
                          if (ok) resetLayout();
                        });
                      }}
                    >
                      <SilkIcon name="arrow_refresh" size={12} /> 기본 레이아웃 복원
                    </button>
                    <button type="button" className="win98-btn-compact win98-btn-primary" onClick={() => void requestClose()}>
                      닫기
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <SectionCard
                    title="에셋 레이아웃 프리셋"
                    icon="layout"
                    right={
                      assetActivePresetId === null ? (
                        <span className="ui-status-pill is-info !py-0 !min-h-[18px] text-[10px]">사용자 지정</span>
                      ) : null
                    }
                    bodyClassName="space-y-2"
                  >
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {ASSET_BUILTIN_PRESETS.map((p) => {
                        const active = assetActivePresetId === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            title={`${p.name} — ${p.description}`}
                            onClick={() => {
                              applyAssetPreset(p.id);
                              announce(`에셋 레이아웃 프리셋 적용됨: ${p.name}`);
                            }}
                            className={`win98-plain-btn text-left p-2 rounded-[var(--ui-radius-sm)] flex flex-col gap-1.5 ui-focus-inset ${
                              active
                                ? "bg-[var(--ui-hover-bg)] border-2 border-[var(--ui-accent)]"
                                : "bg-[var(--ui-surface-alt)] border border-[var(--ui-border)] hover:border-[var(--ui-accent)]"
                            }`}
                          >
                            <div className="w-full h-11 p-1 rounded-[2px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border)]">
                              <LayoutDiagram node={p.build()} />
                            </div>
                            <div className="font-semibold text-[11px] text-[var(--ui-text)] flex items-center gap-1 truncate">
                              {active && <SilkIcon name="accept" size={11} />}
                              <span className="truncate">{p.name}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </SectionCard>

                  <SectionCard title="표시 중인 에셋 창" icon="application_split" bodyClassName="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_ASSET_DOCK_PANES.map((paneId) => {
                        const meta = ASSET_PANE_META[paneId];
                        const isOpen = hasPane(assetDockTree, paneId);
                        const cannotClose = isOpen && visibleAssetPanes.length <= 1;
                        return (
                          <button
                            key={paneId}
                            type="button"
                            aria-pressed={isOpen}
                            disabled={cannotClose}
                            title={meta.hints}
                            onClick={() => {
                              toggleAssetPane(paneId);
                              announce(`${meta.title} ${isOpen ? "닫힘" : "열림"}`);
                            }}
                            className={`win98-btn-compact !min-h-[26px] !px-2.5 text-[11px] ${
                              isOpen ? "is-active" : ""
                            }`}
                          >
                            <SilkIcon name={meta.icon} size={12} />
                            <span>{meta.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </SectionCard>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      className="win98-btn-compact"
                      title={runtimeCaps.is_mobile ? "태블릿 2단 기본 배치로 복원" : "기본 3단 배치로 복원"}
                      onClick={() => {
                        void confirmAction({
                          title: "기본 에셋 배치 복원",
                          message: "에셋 작업 공간 배치를 기본값으로 초기화할까요?",
                          confirmLabel: "초기화",
                          cancelLabel: "취소",
                        }).then((ok) => {
                          if (ok) {
                            resetAssetLayout(runtimeCaps.is_mobile);
                            announce("기본 에셋 배치로 복원됨");
                          }
                        });
                      }}
                    >
                      <SilkIcon name="arrow_refresh" size={12} /> 기본 에셋 배치 복원
                    </button>
                    <button type="button" className="win98-btn-compact win98-btn-primary" onClick={() => void requestClose()}>
                      닫기
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {effectiveTab === "engine" && (
            <div id="settings-panel-engine" role="tabpanel" aria-labelledby="settings-tab-engine" className="space-y-3 bg-[var(--ui-canvas-bg)] -mx-3 -mb-3 p-3">
              <SectionCard title="실행 엔진 모드" icon="cog" bodyClassName="space-y-2">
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
              </SectionCard>

              {draft.engine_mode === "rust_loader" ? (
                <SectionCard title="renpy-rust-loader 옵션" icon="lightning" bodyClassName="space-y-2">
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
                </SectionCard>
              ) : (
                <SectionCard title="Ren'Py SDK 실행 파일" icon="controller" bodyClassName="space-y-2">
                  <label className="block space-y-0.5">
                    <span>경로 (폴더를 입력하면 renpy.exe를 자동으로 찾습니다)</span>
                    <input
                      value={draft.sdk_exe_path}
                      onChange={(e) => setDraft({ ...draft, sdk_exe_path: e.target.value })}
                      placeholder="예: C:\renpy-8.6.2-sdk\renpy.exe"
                      className="w-full h-[24px] px-1.5 font-mono"
                    />
                  </label>
                </SectionCard>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  className="win98-btn-compact"
                  onClick={() => {
                    setCheck("확인 중…");
                    void checkEngine(draft).then(setCheck).catch((e) => setCheck(String(e)));
                  }}
                >
                  엔진 경로 확인
                </button>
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
