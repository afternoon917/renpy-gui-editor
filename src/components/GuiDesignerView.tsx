import { useMemo, useRef, useState } from "react";
import { downloadBlobOrSave, isTauri } from "../lib/api";
import {
  BORDER_STYLE_OPTIONS,
  BUILTIN_GUI_PRESETS, LEGACY_GUI_PRESETS, switchGuiPreset,
  cloneGuiSpec,
  compileGuiDefines,
  compileGuiStylesRpy,
  formatGuiRpyPreview,
  getGuiPreset,
  GUI_SLOT_META,
  matchGuiSlotByFileName,
  parseThemePackJson,
  PATTERN_OPTIONS,
  SAMPLE_SVG_TEMPLATES,
  sanitizeSvgCode,
} from "../lib/guiDesign";
import { buildGuiDesignKitZip } from "../lib/guiSkinRenderer";
import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import type {
  GuiBackgroundSpec,
  GuiBorderStyle,
  GuiPatternKind,
  GuiSlotId,
  GuiSlotSourceMode,
  GuiThemeSpec,
} from "../lib/types";
import { GuiCssEditor } from "./GuiCssEditor";
import { GuiStagePreview, computeSurfaceStyle, type GuiPreviewScreen } from "./GuiStagePreview";
import { SilkIcon } from "./SilkIcon";

type InspectorSection = "preset" | "textbox" | "namebox" | "choice" | "slots" | "apply";
type RightCodeTab = "css" | "gui_rpy" | "styles_rpy";

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const safeHex = /^#[0-9a-f]{6}$/i.test(value.slice(0, 7)) ? value.slice(0, 7) : "#38bdf8";
  return (
    <label className="flex items-center justify-between gap-2 text-[11px]">
      <span className="truncate">{label}</span>
      <span className="flex items-center gap-1 shrink-0">
        <input
          type="color"
          value={safeHex}
          onChange={(e) => onChange(e.target.value)}
          className="w-6 h-5 p-0 border border-[var(--ui-border-strong)] bg-transparent cursor-pointer"
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-[74px] px-1 py-0.5 text-[10.5px] font-mono bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
        />
      </span>
    </label>
  );
}

function RangeRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "px",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block space-y-0.5 text-[10.5px]">
      <div className="flex justify-between">
        <span>{label}</span>
        <span className="font-mono ui-muted">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
      />
    </label>
  );
}

function BackgroundControls({
  bg,
  onChange,
}: {
  bg: GuiBackgroundSpec;
  onChange: (next: GuiBackgroundSpec) => void;
}) {
  return (
    <div className="space-y-1.5 p-2 rounded border border-[var(--ui-border)] bg-[var(--ui-well-bg)]">
      <div className="flex items-center justify-between text-[10.5px]">
        <span className="font-semibold">배경 채우기</span>
        <div className="inline-flex gap-1">
          <button
            type="button"
            className={`win98-btn-compact !min-h-[20px] !px-1.5 text-[10px] ${bg.mode === "solid" ? "is-active" : ""}`}
            onClick={() => onChange({ ...bg, mode: "solid" })}
          >
            단색
          </button>
          <button
            type="button"
            className={`win98-btn-compact !min-h-[20px] !px-1.5 text-[10px] ${bg.mode === "gradient" ? "is-active" : ""}`}
            onClick={() => onChange({ ...bg, mode: "gradient" })}
          >
            그라디언트
          </button>
        </div>
      </div>
      <ColorRow label="시작 색" value={bg.color} onChange={(c) => onChange({ ...bg, color: c })} />
      {bg.mode === "gradient" && (
        <>
          <ColorRow label="끝 색" value={bg.gradientEnd} onChange={(c) => onChange({ ...bg, gradientEnd: c })} />
          <RangeRow label="각도" value={bg.gradientAngle} min={0} max={360} step={5} unit="°" onChange={(v) => onChange({ ...bg, gradientAngle: v })} />
        </>
      )}
      <RangeRow label="불투명도" value={Math.round(bg.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ ...bg, opacity: v / 100 })} />
    </div>
  );
}

export function GuiDesignerView() {
  const {
    projectIndex,
    activeGuiDesign,
    activeGuiCss,
    guiCssDiagnostics,
    guiHasBackup,
    guiDesignDirty,
    projectFonts,
    setActiveGuiDesign,
    setActiveGuiCss,
    applyActiveGuiDesign,
    restoreGuiBackup,
    importGuiFont,
    importGuiFontFile,
    runtimeCaps,
    setStatus,
  } = useEditorStore();
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);

  const spec = activeGuiDesign ?? getGuiPreset("renpy-default");

  const [section, setSection] = useState<InspectorSection>("preset");
  const [screen, setScreen] = useState<GuiPreviewScreen>("dialogue");
  const [inspectOpen, setInspectOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightCodeTab>("css");
  const [focusSelector, setFocusSelector] = useState<{ selector: string; token: number } | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<GuiSlotId>("textbox");
  const [applying, setApplying] = useState(false);

  const [patchGuiRpy, setPatchGuiRpy] = useState(true);
  const [writePngAssets, setWritePngAssets] = useState(true);
  const [writeStylesRpy, setWriteStylesRpy] = useState(true);

  const rangeGesture = useRef(false);
  const inspector = useRef<HTMLDivElement>(null);
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const slotInputRef = useRef<HTMLInputElement | null>(null);
  const themeImportRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);

  const updateSpec = (updater: (prev: GuiThemeSpec) => GuiThemeSpec, continuing = false) => {
    const latest = useEditorStore.getState().activeGuiDesign ?? getGuiPreset("renpy-default");
    const next = updater(cloneGuiSpec(latest));
    setActiveGuiDesign(next, undefined, continuing || rangeGesture.current);
  };

  const applyPreset = (presetId: string) => {
    const next = switchGuiPreset(spec, presetId);
    setActiveGuiDesign(next);
    setStatus(`GUI 프리셋 적용됨: ${next.name}`);
  };

  const compiledDefines = useMemo(() => compileGuiDefines(spec), [spec]);
  const guiRpyPreview = useMemo(() => formatGuiRpyPreview(compiledDefines), [compiledDefines]);
  const stylesRpyPreview = useMemo(() => compileGuiStylesRpy(spec), [spec]);

  const handleSelectPart = (tab: string, selector: string) => {
    if (["preset", "textbox", "namebox", "choice", "slots", "apply"].includes(tab)) {
      setSection(tab as InspectorSection);
    }
    if (selector === ".main-menu-overlay") setSelectedSlot("main_menu_overlay");
    if (selector === ".game-menu-overlay") setSelectedSlot("game_menu_overlay");
    if (rightOpen) setRightTab("css");
    requestAnimationFrame(() => {
      const pane = inspector.current;
      if (pane) pane.scrollTop = selector === ".notify" || selector === ".frame" ? pane.scrollHeight : 0;
    });
    setFocusSelector((prev) => ({ selector, token: (prev?.token ?? 0) + 1 }));
  };

  const handleExportKit = async () => {
    const { blob, fileName, fileCount } = buildGuiDesignKitZip(spec, projectIndex?.name ?? "renpy_game");
    const saved = await downloadBlobOrSave(blob, fileName, "GUI 디자인 키트 ZIP", ["zip"]);
    if (saved) setStatus(`디자인 키트 내보내기 완료 (${fileCount}개 파일): ${saved}`);
  };

  const handleExportCss = async () => {
    const blob = new Blob([activeGuiCss], { type: "text/css;charset=utf-8" });
    await downloadBlobOrSave(blob, `${spec.presetId}-gui.css`, "CSS 스타일시트", ["css"]);
  };

  const handleImportThemePack = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      if (file.name.toLowerCase().endsWith(".css")) {
        setActiveGuiCss(text);
        setRightOpen(true);
        setRightTab("css");
        setStatus(`CSS 파일 불러옴: ${file.name}`);
        return;
      }
      const parsed = parseThemePackJson(text);
      if (parsed) {
        setActiveGuiDesign(parsed.spec, parsed.css);
        setStatus(`테마 팩 불러옴: ${parsed.spec.name}`);
      } else {
        setStatus("유효하지 않은 .renpy-gui.json 파일입니다.");
      }
    };
    reader.readAsText(file);
  };

  const applySingleFileToSlot = (file: File, slotId: GuiSlotId) => {
    const isSvg = file.name.toLowerCase().endsWith(".svg") || file.type === "image/svg+xml";
    if (isSvg) {
      void file.text().then((svgText) => {
        updateSpec((prev) => ({
          ...prev,
          slotOverrides: {
            ...prev.slotOverrides,
            [slotId]: { ...prev.slotOverrides[slotId], mode: "svg", svgCode: svgText, imageFileName: file.name },
          },
        }));
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        updateSpec((prev) => ({
          ...prev,
          slotOverrides: {
            ...prev.slotOverrides,
            [slotId]: {
              ...prev.slotOverrides[slotId],
              mode: "image",
              imageDataUrl: dataUrl,
              imageFileName: file.name,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
            },
          },
        }));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleBatchImport = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let matched = 0;
    for (const file of Array.from(files)) {
      const slot = matchGuiSlotByFileName(file.name);
      if (slot) {
        applySingleFileToSlot(file, slot);
        matched += 1;
      }
    }
    setSection("slots");
    setStatus(
      matched > 0
        ? `이미지 ${matched}장을 파일명에 맞춰 슬롯에 자동 배치했습니다.`
        : "파일명(textbox.png, namebox.png 등)이 일치하는 슬롯을 찾지 못했습니다.",
    );
  };

  const handleApplyToProject = async () => {
    if (!projectIndex) return;
    setApplying(true);
    try {
      await applyActiveGuiDesign({ patchGuiRpy, writePngAssets, writeStylesRpy });
    } finally {
      setApplying(false);
    }
  };

  const handleRestore = async () => {
    if (!window.confirm("백업해 둔 원본 gui.rpy와 PNG 스킨으로 복원할까요?")) return;
    await restoreGuiBackup();
  };

  const selectedSlotMeta = GUI_SLOT_META.find((m) => m.id === selectedSlot) ?? GUI_SLOT_META[0];
  const selectedSlotOv = spec.slotOverrides[selectedSlot] ?? { mode: "css" as GuiSlotSourceMode };
  const svgCheck =
    selectedSlotOv.mode === "svg" && selectedSlotOv.svgCode
      ? sanitizeSvgCode(selectedSlotOv.svgCode, 600, 120)
      : null;

  const sectionTabs: { id: InspectorSection; label: string }[] = [
    { id: "preset", label: "프리셋" },
    { id: "textbox", label: "대사창" },
    { id: "namebox", label: "이름·폰트" },
    { id: "choice", label: "선택·알림" },
    { id: "slots", label: "이미지·SVG" },
    { id: "apply", label: "적용" },
  ];

  return (
    <div
      className="gui-studio flex flex-col flex-1 min-h-0 min-w-0 bg-[var(--ui-bg)]"
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".cm-editor")) return;
        e.preventDefault();
        openContextMenu({
          x: e.clientX,
          y: e.clientY,
          label: "화면 제작 메뉴",
          items: [
            { id: "gui-kit", label: "레이아웃 디자인 키트 내보내기 (ZIP)", icon: "folder_palette", onSelect: () => void handleExportKit() },
            { id: "gui-assets", label: "PNG 에셋 · 9-Slice 시트 보기", icon: "images", onSelect: () => setScreen("assets") },
            { type: "separator" },
            { id: "gui-copy-css", label: "CSS 디자인 코드 복사", icon: "page_copy", onSelect: () => void navigator.clipboard?.writeText(activeGuiCss).catch(() => {}) },
            { id: "gui-reset", label: "현재 프리셋 기본값으로 초기화", icon: "arrow_refresh", onSelect: () => applyPreset(spec.presetId) },
          ],
        });
      }}
    >
      {/* Studio Header Action Bar */}
      <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 border-b border-[var(--ui-border)] bg-[var(--ui-surface)]">
        <div className="flex items-center gap-1.5 pr-2 border-r border-[var(--ui-border)]">
          <button className="win98-btn-compact" aria-expanded={inspectOpen} onClick={() => setInspectOpen(!inspectOpen)}>
            <SilkIcon name="layout" size={14} />{inspectOpen ? "속성 접기" : "속성 열기"}
          </button>
          <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--ui-well-bg)] border border-[var(--ui-border)]">
            {spec.resolution.width}×{spec.resolution.height}
          </span>
          {guiDesignDirty && <span className="text-[10px] text-[var(--ui-warning)] font-semibold">미적용 변경</span>}
        </div>

        <button className="win98-btn-compact" onClick={() => {setInspectOpen(true); setSection("preset"); inspector.current?.scrollTo(0, 0);}}>
          {spec.name} · 프리셋
        </button>

        <button
          type="button"
          className="win98-btn-compact !min-h-[24px] !px-2 text-[11px]"
          onClick={() => void handleExportKit()}
          title="포토샵/클립스튜디오/Figma에서 밑그림으로 쓸 가이드 PNG 묶음(ZIP) 다운로드"
        >
          <SilkIcon name="folder_palette" size={12} />
          <span>디자인 키트 (ZIP)</span>
        </button>

        <input
          ref={batchInputRef}
          type="file"
          accept=".png,.jpg,.jpeg,.webp,.svg"
          multiple
          className="hidden"
          onChange={(e) => {
            handleBatchImport(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="win98-btn-compact !min-h-[24px] !px-2 text-[11px]"
          onClick={() => batchInputRef.current?.click()}
          title="textbox.png, namebox.png 등 여러 파일을 한 번에 불러와 파일명에 맞춰 슬롯에 자동 배치"
        >
          <SilkIcon name="add_photo" size={12} />
          <span>이미지 일괄 가져오기</span>
        </button>

        <input
          ref={themeImportRef}
          type="file"
          accept=".json,.css"
          className="hidden"
          onChange={(e) => {
            handleImportThemePack(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button type="button" className="win98-btn-compact !min-h-[24px] !px-1.5 text-[11px]" onClick={() => themeImportRef.current?.click()} title=".renpy-gui.json 또는 .css 불러오기">
          <SilkIcon name="upload_file" size={12} />
          <span>불러오기</span>
        </button>
        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-2 text-[11px]"
            onClick={() => setRightOpen((v) => !v)}
            title="우측 CSS / Ren'Py 코드 패널 토글"
          >
            <SilkIcon name="page_code" size={12} />
            <span>{rightOpen ? "코드 닫기" : "CSS 코드"}</span>
          </button>

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-2 text-[11px]"
            disabled={!projectIndex || !guiHasBackup}
            onClick={() => void handleRestore()}
            title="백업해 둔 원본 gui.rpy 및 PNG 스킨 복원"
          >
            <SilkIcon name="arrow_refresh" size={12} />
            <span>원본 복원</span>
          </button>

          <button
            type="button"
            className="win98-btn-compact win98-btn-primary !min-h-[24px] !px-2.5 text-[11px]"
            disabled={!projectIndex || applying}
            onClick={() => void handleApplyToProject()}
          >
            <SilkIcon name="tick" size={12} />
            <span>{applying ? "적용 중…" : "프로젝트에 적용"}</span>
          </button>
        </div>
      </div>

      {/* 3-Column Studio Body */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {/* Left Visual Inspector */}
        <aside style={{display: inspectOpen ? undefined : "none"}} className="w-[272px] shrink-0 flex flex-col border-r border-[var(--ui-border)] bg-[var(--ui-surface)] min-h-0">
          <div className="shrink-0 grid grid-cols-3 gap-1 p-1.5 border-b border-[var(--ui-border)] bg-[var(--ui-subbar-bg)]">
            {sectionTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {setSection(t.id); inspector.current?.scrollTo(0, 0);}}
                className={`win98-btn-compact !min-h-[22px] !px-1 text-[10.5px] justify-center ${section === t.id ? "is-active text-[var(--ui-accent)] font-bold" : ""}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div ref={inspector}
            onPointerDownCapture={() => { rangeGesture.current = false; }}
            onChange={e => {
              if (e.target instanceof HTMLInputElement && e.target.type === "range" && e.target.matches(":active"))
                rangeGesture.current = true;
            }}
            onPointerUpCapture={() => { rangeGesture.current = false; }}
            onPointerCancelCapture={() => { rangeGesture.current = false; }}
            onKeyDownCapture={() => { rangeGesture.current = false; }}
            className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2.5 text-[11px]">
            {section === "preset" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {BUILTIN_GUI_PRESETS.map(p => {
                    const active = p.presetId === spec.presetId;
                    return <button key={p.presetId} type="button" aria-pressed={active}
                      onClick={() => applyPreset(p.presetId)}
                      className="win98-plain-btn min-w-0 rounded p-1 border text-left"
                      style={{borderColor: active ? "var(--ui-accent)" : "var(--ui-border)", background: active ? "var(--ui-hover-bg)" : "var(--ui-surface-alt)"}}>
                      <span aria-hidden className="relative block h-16 overflow-hidden rounded-sm mb-1"
                        style={{background: `linear-gradient(160deg, ${p.palette.muted}, ${p.palette.hoverMuted} 62%, ${p.palette.accent})`}}>
                        <span className="absolute inset-x-1 bottom-1 flex items-center justify-center" style={{
                          ...computeSurfaceStyle(p, "textbox", p.textbox.background, p.textbox.borderWidth, p.textbox.borderStyle,
                            p.textbox.borderColor, p.textbox.borderRadius, {...p.textbox.shadow, enabled:false}, p.textbox.pattern, 0.22),
                          height: 30, color: p.palette.text, fontSize: 9,
                        }}>
                          <span className="absolute left-1 -top-2 px-1 rounded-sm" style={{background: p.namebox.background.color, color: p.namebox.color}}>하린</span>
                          여름의 뒷면
                        </span>
                      </span>
                      <span className="font-semibold">{active && "✓ "}{p.name}</span>
                    </button>;
                  })}
                </div>
                <p className="ui-muted">전환해도 프로젝트 폰트와 사용자 이미지는 유지됩니다.</p>
                <details>
                  <summary className="cursor-pointer">기존 디자인</summary>
                  <div className="grid gap-1 py-1">
                    {LEGACY_GUI_PRESETS.map(p => <button key={p.presetId} className="win98-btn-compact"
                      onClick={() => applyPreset(p.presetId)}>{p.name}</button>)}
                  </div>
                </details>
                <div className="space-y-1.5 pt-2 border-t border-[var(--ui-border)]">
                  <div className="font-bold text-[10.5px] ui-muted">테마 팔레트</div>
                  <ColorRow label="강조 (accent)" value={spec.palette.accent} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, accent: c } }))} />
                  <ColorRow label="호버 (hover)" value={spec.palette.hover} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, hover: c } }))} />
                  <ColorRow label="대사 텍스트" value={spec.palette.text} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, text: c } }))} />
                  <ColorRow label="UI 텍스트" value={spec.palette.interfaceText} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, interfaceText: c } }))} />
                  <ColorRow label="메인 메뉴 글자" value={spec.palette.mainMenuText} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, mainMenuText: c } }))} />
                  <ColorRow label="게이지 배경" value={spec.palette.muted} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, muted: c } }))} />
                </div>
              </>
            )}

            {section === "textbox" && (
              <>
                <RangeRow label="대사창 높이" value={spec.textbox.height} min={100} max={420} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, height: v } }))} />
                <RangeRow label="좌우 바깥 여백" value={spec.textbox.marginX} min={0} max={240} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, marginX: v } }))} />
                <RangeRow label="하단 여백" value={spec.textbox.marginBottom} min={0} max={100} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, marginBottom: v } }))} />
                <RangeRow label="내부 패딩 (위)" value={spec.textbox.paddingTop} min={8} max={140} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, paddingTop: v } }))} />
                <RangeRow label="내부 패딩 (좌)" value={spec.textbox.paddingLeft} min={12} max={360} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, paddingLeft: v } }))} />
                <RangeRow label="내부 패딩 (우)" value={spec.textbox.paddingRight} min={12} max={360} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, paddingRight: v } }))} />
                <BackgroundControls bg={spec.textbox.background} onChange={(bg) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, background: bg } }))} />
                <RangeRow label="모서리 둥글기" value={spec.textbox.borderRadius} min={0} max={48} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, borderRadius: v } }))} />
                <RangeRow label="테두리 두께" value={spec.textbox.borderWidth} min={0} max={12} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, borderWidth: v } }))} />
                <label className="flex items-center justify-between gap-2">
                  <span>테두리 종류</span>
                  <select
                    value={spec.textbox.borderStyle}
                    onChange={(e) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, borderStyle: e.target.value as GuiBorderStyle } }))}
                    className="px-1.5 py-0.5 text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                  >
                    {BORDER_STYLE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </label>
                <ColorRow label="테두리 색상" value={spec.textbox.borderColor} onChange={(c) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, borderColor: c } }))} />
                <label className="flex items-center justify-between gap-2">
                  <span>표면 패턴</span>
                  <select
                    value={spec.textbox.pattern}
                    onChange={(e) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, pattern: e.target.value as GuiPatternKind } }))}
                    className="px-1.5 py-0.5 text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                  >
                    {PATTERN_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={spec.textbox.shadow.enabled} onChange={(e) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, shadow: { ...s.textbox.shadow, enabled: e.target.checked } } }))} />
                    그림자
                  </span>
                  {spec.textbox.shadow.enabled && (
                    <input type="number" min={0} max={36} value={spec.textbox.shadow.blur} onChange={(e) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, shadow: { ...s.textbox.shadow, blur: Number(e.target.value) || 0 } } }))} className="w-16 px-1 py-0.5 font-mono text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]" />
                  )}
                </label>
              </>
            )}

            {section === "namebox" && (
              <>
                <RangeRow label="이름표 X 오프셋" value={spec.namebox.xOffset} min={0} max={600} onChange={(v) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, xOffset: v } }))} />
                <RangeRow label="이름표 Y 오프셋" value={spec.namebox.yOffset} min={-90} max={90} onChange={(v) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, yOffset: v } }))} />
                <ColorRow label="이름 글자 색" value={spec.namebox.color} onChange={(c) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, color: c } }))} />
                <BackgroundControls bg={spec.namebox.background} onChange={(bg) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, background: bg } }))} />
                <RangeRow label="모서리 둥글기" value={spec.namebox.borderRadius} min={0} max={36} onChange={(v) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, borderRadius: v } }))} />
                <div className="space-y-1.5 pt-2 border-t border-[var(--ui-border)]">
                  <div className="flex items-center justify-between">
                    <strong className="text-[10.5px] ui-muted">폰트 및 타이포</strong>
                    <input
                      ref={fontInputRef}
                      type="file"
                      accept=".ttf,.otf,.ttc"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          void importGuiFontFile(f).then((rel) => {
                            if (rel) {
                              updateSpec((s) => ({
                                ...s,
                                typography: { ...s.typography, textFont: rel, nameFont: rel, interfaceFont: rel },
                              }));
                            }
                          });
                        }
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
                      onClick={() => {
                        if (!isTauri() || runtimeCaps.is_mobile) {
                          fontInputRef.current?.click();
                          return;
                        }
                        void importGuiFont().then((rel) => {
                          if (rel) {
                            updateSpec((s) => ({
                              ...s,
                              typography: { ...s.typography, textFont: rel, nameFont: rel, interfaceFont: rel },
                            }));
                          }
                        });
                      }}
                    >
                      + 폰트 추가
                    </button>
                  </div>
                  <label className="block space-y-0.5">
                    <span>본문 폰트</span>
                    <input
                      list="gui-project-fonts"
                      value={spec.typography.textFont}
                      onChange={(e) => updateSpec((s) => ({ ...s, typography: { ...s.typography, textFont: e.target.value, nameFont: e.target.value, interfaceFont: e.target.value } }))}
                      className="w-full px-1.5 py-0.5 font-mono text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                    />
                    <datalist id="gui-project-fonts">
                      <option value="DejaVuSans.ttf" />
                      <option value="SourceHanSansLite.ttf" />
                      {projectFonts.map((f) => <option key={f} value={f} />)}
                    </datalist>
                  </label>
                  <RangeRow label="대사 글자 크기" value={spec.typography.textSize} min={14} max={44} onChange={(v) => updateSpec((s) => ({ ...s, typography: { ...s.typography, textSize: v } }))} />
                  <RangeRow label="이름 글자 크기" value={spec.typography.nameSize} min={14} max={48} onChange={(v) => updateSpec((s) => ({ ...s, typography: { ...s.typography, nameSize: v } }))} />
                  <RangeRow label="줄간격 배율" value={spec.typography.lineHeight} min={1} max={2.2} step={0.05} unit="×" onChange={(v) => updateSpec((s) => ({ ...s, typography: { ...s.typography, lineHeight: v } }))} />
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={spec.typography.textShadow.enabled} onChange={(e) => updateSpec((s) => ({ ...s, typography: { ...s.typography, textShadow: { ...s.typography.textShadow, enabled: e.target.checked } } }))} />
                    <span>텍스트 그림자 / 외곽선</span>
                  </label>
                </div>
              </>
            )}

            {section === "choice" && (
              <>
                <RangeRow label="선택지 너비" value={spec.choice.width} min={300} max={spec.resolution.width - 80} onChange={(v) => updateSpec((s) => ({ ...s, choice: { ...s.choice, width: v } }))} />
                <RangeRow label="선택지 간격" value={spec.choice.spacing} min={0} max={48} onChange={(v) => updateSpec((s) => ({ ...s, choice: { ...s.choice, spacing: v } }))} />
                <div className="font-semibold pt-1">기본 상태</div>
                <BackgroundControls bg={spec.choice.idle.background} onChange={(bg) => updateSpec((s) => ({ ...s, choice: { ...s.choice, idle: { ...s.choice.idle, background: bg } } }))} />
                <ColorRow label="글자 색 (기본)" value={spec.choice.idle.textColor} onChange={(c) => updateSpec((s) => ({ ...s, choice: { ...s.choice, idle: { ...s.choice.idle, textColor: c } } }))} />
                <div className="font-semibold pt-1">호버 상태</div>
                <BackgroundControls bg={spec.choice.hover.background} onChange={(bg) => updateSpec((s) => ({ ...s, choice: { ...s.choice, hover: { ...s.choice.hover, background: bg } } }))} />
                <ColorRow label="글자 색 (호버)" value={spec.choice.hover.textColor} onChange={(c) => updateSpec((s) => ({ ...s, choice: { ...s.choice, hover: { ...s.choice.hover, textColor: c } } }))} />
                <div className="space-y-1.5 pt-2 border-t border-[var(--ui-border)]">
                  <strong className="text-[10.5px] ui-muted">알림 / 프레임</strong>
                  <BackgroundControls bg={spec.notify.background} onChange={(bg) => updateSpec((s) => ({...s, notify: {...s.notify, background: bg}}))} />
                  <ColorRow label="알림 글자 색" value={spec.notify.textColor} onChange={(c) => updateSpec((s) => ({ ...s, notify: { ...s.notify, textColor: c } }))} />
                  <BackgroundControls bg={spec.frame.background} onChange={(bg) => updateSpec((s) => ({ ...s, frame: { ...s.frame, background: bg } }))} />
                </div>
              </>
            )}

            {section === "slots" && (
              <div className="space-y-2">
                <p className="text-[10.5px] ui-muted leading-snug">
                  슬롯별로 <strong>CSS 자동 생성</strong>, <strong>직접 만든 PNG/이미지</strong>, <strong>SVG 벡터 코드</strong>를 자유롭게 섞어 쓸 수 있습니다.
                </p>
                <label className="block space-y-0.5">
                  <span className="font-semibold">편집할 GUI 슬롯</span>
                  <select
                    value={selectedSlot}
                    onChange={(e) => setSelectedSlot(e.target.value as GuiSlotId)}
                    className="w-full px-1.5 py-1 text-[11px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                  >
                    {GUI_SLOT_META.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({spec.slotOverrides[m.id]?.mode ?? "css"})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="text-[10px] ui-muted font-mono">{selectedSlotMeta.relPath}</div>

                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ["css", "CSS 생성"],
                      ["image", "PNG/이미지"],
                      ["svg", "SVG 코드"],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className={`win98-btn-compact !min-h-[22px] !px-1 text-[10px] justify-center ${selectedSlotOv.mode === mode ? "is-active text-[var(--ui-accent)] font-bold" : ""}`}
                      onClick={() => {
                        updateSpec((prev) => ({
                          ...prev,
                          slotOverrides: {
                            ...prev.slotOverrides,
                            [selectedSlot]: {
                              ...prev.slotOverrides[selectedSlot],
                              mode,
                              svgCode:
                                mode === "svg" && !prev.slotOverrides[selectedSlot]?.svgCode
                                  ? SAMPLE_SVG_TEMPLATES.find((t) => t.slotHint === selectedSlot)?.code ??
                                    SAMPLE_SVG_TEMPLATES[0].code
                                  : prev.slotOverrides[selectedSlot]?.svgCode,
                            },
                          },
                        }));
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {selectedSlotOv.mode === "image" && (
                  <div className="space-y-1.5 p-2 rounded border border-[var(--ui-border)] bg-[var(--ui-well-bg)]">
                    <input
                      ref={slotInputRef}
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.svg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) applySingleFileToSlot(f, selectedSlot);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="win98-btn-compact w-full justify-center"
                      onClick={() => slotInputRef.current?.click()}
                    >
                      <SilkIcon name="add_photo" size={12} />
                      <span>이미지 파일 선택...</span>
                    </button>
                    {selectedSlotOv.imageDataUrl && (
                      <div className="space-y-1">
                        <img src={selectedSlotOv.imageDataUrl} alt={selectedSlotMeta.label} className="w-full max-h-24 object-contain bg-black/30 rounded border border-[var(--ui-border)]" />
                        <div className="text-[10px] ui-muted font-mono truncate">
                          {selectedSlotOv.imageFileName} ({selectedSlotOv.naturalWidth}×{selectedSlotOv.naturalHeight})
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {selectedSlotOv.mode === "svg" && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap gap-1">
                      {SAMPLE_SVG_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          className="win98-plain-btn px-1.5 py-0.5 text-[9.5px] border border-[var(--ui-border)] rounded bg-[var(--ui-well-bg)] hover:bg-[var(--ui-hover-bg)]"
                          onClick={() => {
                            updateSpec((prev) => ({
                              ...prev,
                              slotOverrides: {
                                ...prev.slotOverrides,
                                [selectedSlot]: { ...prev.slotOverrides[selectedSlot], mode: "svg", svgCode: tpl.code },
                              },
                            }));
                          }}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      aria-label="커스텀 SVG 코드"
                      rows={8}
                      value={selectedSlotOv.svgCode ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateSpec((prev) => ({
                          ...prev,
                          slotOverrides: {
                            ...prev.slotOverrides,
                            [selectedSlot]: { ...prev.slotOverrides[selectedSlot], mode: "svg", svgCode: val },
                          },
                        }));
                      }}
                      className="w-full p-1.5 font-mono text-[10px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                    />
                    {svgCheck && !svgCheck.ok && (
                      <div className="text-[10px] text-[var(--ui-danger)]">{svgCheck.error}</div>
                    )}
                    {svgCheck && svgCheck.ok && (
                      <img src={svgCheck.dataUrl} alt="svg preview" className="w-full max-h-20 object-contain bg-black/30 rounded border border-[var(--ui-border)]" />
                    )}
                  </div>
                )}

                {selectedSlotMeta.isNineSlice && (
                  <button
                    type="button"
                    className="win98-btn-compact w-full justify-center"
                    onClick={() => setScreen("assets")}
                  >
                    <SilkIcon name="images" size={12} />
                    <span>9-Slice 분할선 에디터 열기</span>
                  </button>
                )}
              </div>
            )}

            {section === "apply" && (
              <div className="space-y-2.5">
                <p className="text-[10.5px] ui-muted leading-snug">
                  최초 적용 시 원본 <code className="text-[var(--ui-text)]">gui.rpy</code>와 덮어쓸 PNG들을{" "}
                  <code className="text-[var(--ui-text)]">.renpy-studio/gui-backup/</code>에 자동 백업합니다.
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={patchGuiRpy} onChange={(e) => setPatchGuiRpy(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>game/gui.rpy 변수 패치</strong>
                    <br />
                    <span className="ui-muted text-[10px]">색상·폰트·좌표·9-Slice Borders 반영</span>
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={writePngAssets} onChange={(e) => setWritePngAssets(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>game/gui/*.png 스킨 생성</strong>
                    <br />
                    <span className="ui-muted text-[10px]">CSS·커스텀 이미지·SVG 기반 20+종 PNG 저장</span>
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={writeStylesRpy} onChange={(e) => setWriteStylesRpy(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>gui_studio_styles.rpy 추가</strong>
                    <br />
                    <span className="ui-muted text-[10px]">screens.rpy 무수정 · 외곽선·줄간격 적용</span>
                  </span>
                </label>

                <button
                  type="button"
                  className="win98-btn-compact w-full justify-center"
                  onClick={() => void handleExportCss()}
                >
                  <SilkIcon name="page_code" size={12} />
                  <span>CSS 파일(.css)만 내보내기</span>
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Center 16:9 Interactive Preview Stage */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col">
          <GuiStagePreview
            spec={spec}
            screen={screen}
            onScreenChange={setScreen}
            onUpdateSpec={updateSpec}
            onSelectPart={handleSelectPart}
          />
        </main>

        {/* Right Bidirectional CSS / Ren'Py Code Panel */}
        {rightOpen && (
          <section className="gui-code-panel w-[360px] xl:w-[400px] shrink-0 flex flex-col border-l border-[var(--ui-border)] bg-[var(--ui-surface)] min-h-0">
            <div className="shrink-0 flex items-center gap-1 px-2 py-1.5 border-b border-[var(--ui-border)] bg-[var(--ui-subbar-bg)]">
              {(
                [
                  ["css", "CSS 디자인 코드"],
                  ["gui_rpy", "생성 gui.rpy"],
                  ["styles_rpy", "추가 styles.rpy"],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setRightTab(tabId)}
                  className={`win98-btn-compact !min-h-[22px] !px-1.5 text-[10.5px] ${rightTab === tabId ? "is-active text-[var(--ui-accent)] font-bold" : ""}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {rightTab === "css" && (
                <GuiCssEditor
                  value={activeGuiCss}
                  onChange={setActiveGuiCss}
                  diagnostics={guiCssDiagnostics}
                  focusSelector={focusSelector}
                  onFormat={() => setActiveGuiDesign(spec)}
                />
              )}
              {rightTab === "gui_rpy" && (
                <pre className="w-full h-full overflow-auto p-2.5 text-[11px] font-mono bg-[var(--ui-code-bg)] text-[var(--ui-code-text)] leading-relaxed">
                  {guiRpyPreview}
                </pre>
              )}
              {rightTab === "styles_rpy" && (
                <pre className="w-full h-full overflow-auto p-2.5 text-[11px] font-mono bg-[var(--ui-code-bg)] text-[var(--ui-code-text)] leading-relaxed">
                  {stylesRpyPreview}
                </pre>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
