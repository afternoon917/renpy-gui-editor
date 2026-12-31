import {createPortal} from "react-dom";
import {useBench} from "../store/workbench";
import { useEffect,useMemo, useRef, useState } from "react";
import { downloadBlobOrSave, isTauri } from "../lib/api";
import { confirmAction } from "../lib/confirmDialog";
import {
  BORDER_STYLE_OPTIONS,
  cloneGuiSpec,
  compileGuiDefines,
  compileGuiStylesRpy,
  formatGuiRpyPreview,
  getGuiPreset,
  GUI_SLOT_META,
  guiPx,
  isSafeGuiImageUrl,
  matchGuiSlotByFileName,
  parseThemePackJson,
  PATTERN_OPTIONS,
  SAMPLE_SVG_TEMPLATES,
  sanitizeSvgCode,
  scaleGuiSpec,
} from "../lib/guiDesign";
import { buildGuiDesignKitZip } from "../lib/guiSkinRenderer";
import { hasPane } from "../lib/dockLayout";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import type {
  GuiBackgroundSpec,
  GuiBorderStyle,
  GuiPatternKind,
  GuiSlotId,
  GuiSlotSourceMode,
  GuiThemeSpec,
} from "../lib/types";
import { useAssetDockSlots } from "./dock/AssetDockSlots";
import { GuiCssEditor } from "./GuiCssEditor";
import { GuiPresets, GuiDialog } from "./GuiDialogs";
import { MenuButton } from "./ui/MenuButton";
import { GuiStagePreview, type InspectorSection, type GuiPreviewScreen, type GuiStageViewState } from "./GuiStagePreview";
import { SilkIcon } from "./SilkIcon";
import { SectionCard } from "./ui/SectionCard";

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
    <label className="flex items-center justify-between gap-2 text-[11px] min-w-0">
      <span className="truncate">{label}</span>
      <span className="flex items-center gap-1.5 shrink-0">
        <input
          type="color"
          value={safeHex}
          onChange={(e) => onChange(e.target.value)}
          className="w-6 h-[22px] p-0 border border-[var(--ui-border-strong)] rounded-sm bg-[var(--ui-inset-bg)] cursor-pointer"
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-[74px] h-[22px] px-1.5 text-[10.5px] font-mono tabular-nums bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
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
    <label className="block space-y-1 text-[11px] min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate">{label}</span>
        <span className="font-mono tabular-nums text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--ui-chrome-bg)] border border-[var(--ui-border)] text-[var(--ui-text)] shrink-0 leading-none">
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
  title = "배경 채우기",
}: {
  bg: GuiBackgroundSpec;
  onChange: (next: GuiBackgroundSpec) => void;
  title?: string;
}) {
  return (
    <div className="space-y-2 pt-2 border-t border-[var(--ui-border)]">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold">{title}</span>
        <div className="ui-segmented">
          <button
            type="button"
            className="!min-h-[20px] !px-2 text-[10px]"
            aria-pressed={bg.mode === "solid"}
            onClick={() => onChange({ ...bg, mode: "solid" })}
          >
            단색
          </button>
          <button
            type="button"
            className="!min-h-[20px] !px-2 text-[10px]"
            aria-pressed={bg.mode === "gradient"}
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

export function GuiDesignerView({
  tools,
  stageHidden = false,
}: {
  tools: HTMLDivElement | null;
  stageHidden?: boolean;
}) {
  const slots = useAssetDockSlots();
  const codeOpen = useLayoutStore((s) => hasPane(s.assetDockTree, "asset_code"));
  const editing=useBench(s=>s.editing)
  const currentId=useBench(s=>s.current?.id)
  const writable=()=>useBench.getState().editing&&useBench.getState().current?.id===currentId

  const {
    projectIndex,
    activeGuiDesign,
    activeGuiCss,
    guiCssDiagnostics,
    guiHasBackup,
    exportDesign,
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

  const [section, setSection] = useState<InspectorSection>("textbox");
  const [dialog,setDialog] = useState<"apply"|"presets"|null>(null);
  const [failure,setFailure] = useState("");
  const [showToast,setShowToast] = useState(false);
  const [screen, setScreen] = useState<GuiPreviewScreen>("dialogue");

  const [rightTab, setRightTab] = useState<RightCodeTab>("css");
  const [focusSelector, setFocusSelector] = useState<{ selector: string; token: number } | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<GuiSlotId>("textbox");
  const [applying, setApplying] = useState(false);

  const [patchGuiRpy, setPatchGuiRpy] = useState(true);
  const [writePngAssets, setWritePngAssets] = useState(true);
  const [writeStylesRpy, setWriteStylesRpy] = useState(true);

  const rangeGesture = useRef(false);
  const inspector = useRef<HTMLDivElement>(null);
  const stageView = useRef<GuiStageViewState | null>(null);
  const stageRoot = useRef(projectIndex?.root_path);
  if (stageRoot.current !== projectIndex?.root_path) {
    stageRoot.current = projectIndex?.root_path;
    stageView.current = null;
  }
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const slotInputRef = useRef<HTMLInputElement | null>(null);
  const themeImportRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);

  const updateSpec = (updater: (prev: GuiThemeSpec) => GuiThemeSpec, continuing = false) => {
    if(!writable())return
    const { activeGuiDesign: active, activeGuiCss: css, guiCssDiagnostics: notes } = useEditorStore.getState();
    const next = updater(cloneGuiSpec(active ?? getGuiPreset("renpy-default")));
    setActiveGuiDesign(next, undefined, continuing || rangeGesture.current);
    // 비주얼 편집은 CSS를 새로 쓰므로 직접 쓴 내용이 있었다면 알립니다 (새로 쓴 뒤에는 남아 있지 않아 한 번만 뜹니다).
    if (notes.length > 0 || css.replace(/^\/\* Ren'Py Studio GUI Design CSS[^\n]*\*\//, "").includes("/*")) {
      setStatus("직접 쓴 CSS 주석과 지원하지 않는 선언은 비주얼 편집으로 정리되었습니다. Ctrl+Z로 되돌릴 수 있습니다.");
    }
  };

  // 슬라이더 상한은 720p 기준이라 큰 해상도에서는 함께 늘립니다.
  const maxPx = (v: number) => Math.max(v, guiPx(spec, v));
  const compiledDefines = useMemo(() => compileGuiDefines(spec), [spec]);
  const guiRpyPreview = useMemo(() => formatGuiRpyPreview(compiledDefines), [compiledDefines]);
  const stylesRpyPreview = useMemo(() => compileGuiStylesRpy(spec), [spec]);

  function openSection(tab: InspectorSection) {
    useLayoutStore.getState().ensureAssetPaneVisible("asset_inspector");
    setSection(tab);
    inspector.current?.scrollTo(0, 0);
    if (tab === "notify") setShowToast(true);
    if (tab === "notify" || tab === "namebox" || tab === "textbox") setSelectedSlot(tab);
    if (tab === "choice") setSelectedSlot("choice_idle");
    if (tab === "menu") setSelectedSlot(screen === "game_menu" ? "game_menu_overlay" : "main_menu_overlay");
    if (tab === "choice") setScreen("choice");
    else if (tab === "menu") setScreen(screen === "game_menu" ? screen : "main_menu");
    else if (tab !== "slots" && (tab !== "colors" || screen === "assets")) setScreen("dialogue");
  }

  function changeScreen(next: GuiPreviewScreen) {
    setScreen(next);
    if (next === "assets" && !selectedSlotMeta.isNineSlice) setSelectedSlot("namebox");
    if (next === "main_menu") setSelectedSlot("main_menu_overlay");
    if (next === "game_menu") setSelectedSlot("game_menu_overlay");
    if (next === "choice") setSelectedSlot("choice_idle");
    if (next === "dialogue") setSelectedSlot("textbox");
    setSection(next === "assets" ? "slots" : next === "dialogue" ? "textbox" : next === "choice" ? "choice" : "menu");
    inspector.current?.scrollTo(0, 0);
  }

  const handleSelectPart = (tab: InspectorSection, selector: string) => {
    openSection(tab);
    if (selector === ".frame") setSelectedSlot("frame");
    if (selector === ".namebox") setSelectedSlot("namebox");
    if (selector === ".textbox") setSelectedSlot("textbox");
    if (selector === ".notify") setSelectedSlot("notify");
    if (selector === ".choice-button") setSelectedSlot("choice_idle");
    if (selector === ".choice-button:hover") setSelectedSlot("choice_hover");
    if (selector === ".main-menu-overlay") setSelectedSlot("main_menu_overlay");
    if (selector === ".game-menu-overlay") setSelectedSlot("game_menu_overlay");
    if (selector === ".frame" || selector.endsWith(":hover")) {
      requestAnimationFrame(() => {
        const pane = inspector.current;
        if (pane) pane.scrollTop = pane.scrollHeight;
      });
    }
    if (codeOpen) setRightTab("css");
    setFocusSelector((prev) => ({ selector, token: (prev?.token ?? 0) + 1 }));
  };

  const handleExportKit = async () => {
    const { blob, fileName, fileCount } = buildGuiDesignKitZip(spec, projectIndex?.name ?? "renpy_game");
    const saved = await downloadBlobOrSave(blob, fileName, "이미지 제작 가이드 ZIP", ["zip"]);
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
        if(!writable())return;setActiveGuiCss(text);
        useLayoutStore.getState().ensureAssetPaneVisible("asset_code");
        setRightTab("css");
        setStatus(`CSS 파일 불러옴: ${file.name}`);
        return;
      }
      const parsed = parseThemePackJson(text);
      if (parsed) {
        if(!writable())return;
        const { width, height } = parsed.spec.resolution;
        const target = spec.resolution;
        // 치수를 환산하면 파일의 CSS는 이전 해상도 기준이므로 새로 만듭니다.
        const same = width === target.width && height === target.height;
        setActiveGuiDesign(scaleGuiSpec(parsed.spec, target), same ? parsed.css : undefined);
        setStatus(
          `디자인 불러옴: ${parsed.spec.name}` +
            (same
              ? ""
              : ` (${width}×${height} → ${target.width}×${target.height}에 맞춤)`),
        );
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
        const check = sanitizeSvgCode(svgText, 600, 120);
        if (!check.ok) {
          setStatus(`${file.name}: ${check.error}`);
          return;
        }
        updateSpec((prev) => ({
          ...prev,
          slotOverrides: {
            ...prev.slotOverrides,
            [slotId]: { ...prev.slotOverrides[slotId], mode: "svg", svgCode: svgText, imageFileName: file.name },
          },
        }));
      }).catch(() => setStatus(`파일을 읽지 못했습니다: ${file.name}`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setStatus(`파일을 읽지 못했습니다: ${file.name}`);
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
      img.onerror = () => setStatus(`이미지를 불러올 수 없습니다: ${file.name}`);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleBatchImport = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let matched = 0;
    const used = new Set<GuiSlotId>();
    const skipped: string[] = [];
    for (const file of Array.from(files)) {
      const slot = matchGuiSlotByFileName(file.name);
      if (slot && used.has(slot)) skipped.push(file.name);
      else if (slot) {
        used.add(slot);
        applySingleFileToSlot(file, slot);
        matched += 1;
      }
    }
    openSection("slots");
    setStatus(
      matched > 0
        ? `이미지 ${matched}장을 파일명에 맞춰 화면 요소에 자동 배치했습니다.` +
            (skipped.length > 0 ? ` 같은 요소에 해당해 건너뜀: ${skipped.join(", ")}` : "")
        : "파일명(textbox.png, namebox.png 등)이 일치하는 화면 요소를 찾지 못했습니다.",
    );
  };

  const handleApplyToProject = async () => {
    if (!projectIndex) return;
    setApplying(true);
    try {
      setFailure("");
      if (await applyActiveGuiDesign({ patchGuiRpy, writePngAssets, writeStylesRpy })) setDialog(null);
      else setFailure(useEditorStore.getState().statusMessage ?? "게임에 적용하지 못했습니다.");
    } finally {
      setApplying(false);
    }
  };

  const handleRestore = async () => {
    const ok = await confirmAction({
      title: "원본 복원",
      message: [
        "적용 전의 코드와 이미지로 복원할까요? 앱이 바꾼 파일만 되돌리며, 저장한 시안은 유지됩니다.",
        isTauri()
          ? "지금 파일은 .renpy-studio/gui-before-restore/에 보관합니다 (다음 복원 때 새로 바뀜)."
          : "적용 후 직접 고친 내용은 사라집니다.",
      ].join("\n"),
      confirmLabel: "복원",
      cancelLabel: "취소",
      danger: true,
    });
    if (!ok) return;
    await restoreGuiBackup();
  };

  const selectedSlotMeta = GUI_SLOT_META.find((m) => m.id === selectedSlot) ?? GUI_SLOT_META[0];
  const selectedSlotOv = spec.slotOverrides[selectedSlot] ?? { mode: "css" as GuiSlotSourceMode };
  const svgCheck =
    selectedSlotOv.mode === "svg" && selectedSlotOv.svgCode
      ? sanitizeSvgCode(selectedSlotOv.svgCode, 600, 120)
      : null;

  const sectionTabs: { id: InspectorSection; label: string }[] = [
    { id: "textbox", label: "대사창" },
    { id: "namebox", label: "이름표" },
    { id: "font", label: "글꼴" },
    { id: "choice", label: "선택지" },
    { id: "quick", label: "빠른 메뉴" },
    { id: "notify", label: "알림" },
    { id: "menu", label: "메뉴" },
    { id: "colors", label: "색상" },
    { id: "slots", label: "이미지" },
  ];

  useEffect(()=>{
    const label=sectionTabs.find(t=>t.id===section)?.label??""
    useBench.setState({selection:label})
  },[section])
  const handleGuiContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest(".cm-editor")) return;
    e.preventDefault();
    openContextMenu({
      x: e.clientX,
      y: e.clientY,
      label: "GUI 시안",
      items: [
        { id: "gui-kit", label: "이미지 제작 가이드 내보내기 (ZIP)…", icon: "folder_palette", onSelect: () => void handleExportKit() },
        { id: "gui-assets", label: "이미지 분할선 편집", icon: "images", onSelect: () => changeScreen("assets") },
        { type: "separator" },
        { id: "gui-copy-css", label: "CSS 복사", icon: "page_copy", onSelect: () => void navigator.clipboard?.writeText(activeGuiCss).catch(() => {}) },
        { disabled:!editing,id: "gui-presets", label: "디자인 프리셋…", onSelect: () => setDialog("presets") },
      ],
    });
  };
  return (
    <>
      {dialog === "presets" && <GuiPresets current={spec} css={activeGuiCss} close={()=>setDialog(null)}
        useDesign={(next,css)=>{setActiveGuiDesign(next,css); setStatus("프리셋을 불러왔습니다. Ctrl+Z로 되돌릴 수 있습니다.")}}/>}
      {dialog === "apply" && <GuiDialog title="게임에 적용" busy={applying} close={()=>setDialog(null)}>
        <fieldset className="gui-apply-body" disabled={applying}>
                <p className="text-[10.5px] ui-muted leading-snug">
                  이 시안을 저장한 후 선택한 항목을 게임에 적용합니다.{" "}
                  {isTauri() ? "원본은 .renpy-studio/gui-backup/에 백업합니다." : "원본은 이 브라우저에 백업합니다."}
                  {" "}디자인 메뉴에서 원본을 복원할 수 있습니다. 직접 수정한 screens.rpy에서는 위치가 다를 수 있습니다.
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={patchGuiRpy} onChange={(e) => setPatchGuiRpy(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>색상·글꼴·위치 변경</strong>
                    <br />
                    <span className="ui-muted text-[10px]">game/gui.rpy</span>
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={writePngAssets} onChange={(e) => setWritePngAssets(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>화면 이미지 생성</strong>
                    <br />
                    <span className="ui-muted text-[10px]">game/gui/*.png</span>
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={writeStylesRpy} onChange={(e) => setWriteStylesRpy(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>글자 스타일·선택지와 알림 위치 변경</strong>
                    <br />
                    <span className="ui-muted text-[10px]">game/gui_studio_styles.rpy</span>
                  </span>
                </label>

        </fieldset>
        <footer>
          {failure && <p role="alert">{failure}</p>}
          <button className="win98-btn-compact" disabled={applying} onClick={()=>setDialog(null)}>취소</button>
          <button className="win98-btn-compact win98-btn-primary" disabled={applying||!(patchGuiRpy||writePngAssets||writeStylesRpy)} onClick={()=>void handleApplyToProject()}>{applying?"적용 중…":"선택한 항목 적용"}</button>
        </footer>
      </GuiDialog>}

      {tools&&createPortal(<>
        <MenuButton label="디자인" ariaLabel="시안 도구" items={[
          {id:"presets",label:"디자인 프리셋…",disabled:!editing,onSelect:()=>setDialog("presets")},
          {id:"json",label:"디자인 내보내기 (JSON)…",onSelect:()=>void exportDesign()},
          {id:"import",disabled:!editing,label:"불러오기 (JSON, CSS)…",onSelect:()=>themeImportRef.current?.click()},
          {id:"css",label:"CSS 내보내기…",onSelect:()=>void handleExportCss()},
          {id:"kit",label:"이미지 제작 가이드 내보내기 (ZIP)…",onSelect:()=>void handleExportKit()},
          {type:"separator"},
          {id:"restore",label:"프로젝트 원본 복원…",disabled:!projectIndex||!guiHasBackup,onSelect:()=>void handleRestore()},
        ]}/>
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
        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            className={`win98-btn-compact !min-h-[26px] !px-2 ${codeOpen ? "is-active" : ""}`}
            aria-pressed={codeOpen}
            aria-label="CSS·Ren'Py 코드 보기"
            onClick={() => useLayoutStore.getState().toggleAssetPane("asset_code")}
            title={codeOpen ? "GUI 코드 창 닫기" : "GUI 코드 창 열기"}
          >
            <SilkIcon name="page_code" size={14} />
          </button>

          <button
            type="button"
            className="win98-btn-compact win98-btn-primary !min-h-[24px] !px-2.5 text-[11px]"
            disabled={!projectIndex || applying}
            onClick={() => {setFailure("");setDialog("apply")}}
          >
            <SilkIcon name="tick" size={12} />
            <span>{applying ? "적용 중…" : "게임에 적용…"}</span>
          </button>
        </div>
      </>,tools)}

      {/* Docked Visual Inspector */}
      {slots.asset_inspector && createPortal(
        <div
          className="gui-studio flex flex-col flex-1 w-full h-full min-h-0 min-w-0 bg-[var(--ui-bg)]"
          onContextMenu={handleGuiContextMenu}
        >
        <aside className="flex-1 w-full flex flex-col bg-[var(--ui-canvas-bg)] min-h-0">
          <div className="shrink-0 flex items-center gap-2 px-2.5 py-2 bg-[var(--ui-chrome-bg)] border-b border-[var(--ui-border)]">
            <select aria-label="편집할 요소" className="flex-1 min-w-0 h-[26px] px-1.5 text-[11px] font-semibold" value={section} onChange={e=>openSection(e.target.value as InspectorSection)}>
              {sectionTabs.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <button
              type="button"
              onClick={() => useBench.setState({ editing: !editing })}
              title={editing ? "클릭해 탐색(읽기 전용) 모드로 전환" : "클릭해 편집 모드로 전환"}
              aria-label={editing ? "편집 중 (클릭해 읽기 전용 전환)" : "편집 시작 (현재 읽기 전용)"}
              aria-pressed={editing}
              className={`win98-btn-compact shrink-0 !min-h-[24px] !px-2 text-[11px] ${
                editing ? "is-active" : "win98-btn-primary"
              }`}
            >
              <SilkIcon name={editing ? "tick" : "wrench"} size={12} />
              <span>{editing ? "편집 중" : "편집 시작"}</span>
            </button>
          </div>
          {!editing && (
            <div className="px-2.5 py-1.5 bg-[var(--ui-status-warn-bg)] text-[var(--ui-status-warn-fg)] border-b border-[var(--ui-border)] text-[10.5px] leading-snug shrink-0">
              현재 읽기 전용 미리보기입니다. 값을 바꾸려면 위 &lsquo;편집 시작&rsquo;을 누르세요.
            </div>
          )}
          <div ref={inspector}
            onPointerDownCapture={() => {
              rangeGesture.current = false;
              const clear = () => {
                rangeGesture.current = false;
              };
              window.addEventListener("pointerup", clear, { once: true });
              window.addEventListener("pointercancel", clear, { once: true });
            }}
            onChange={e => {
              if (e.target instanceof HTMLInputElement && e.target.type === "range" && e.target.matches(":active"))
                rangeGesture.current = true;
            }}
            onPointerUpCapture={() => { rangeGesture.current = false; }}
            onPointerCancelCapture={() => { rangeGesture.current = false; }}
            onKeyDownCapture={() => { rangeGesture.current = false; }}
            className="flex-1 min-h-0 overflow-y-auto p-2.5 pr-3 text-[11px]">
            <fieldset disabled={!editing} className="space-y-2.5 min-w-0 border-0 p-0 bg-transparent">
            {section === "colors" && (
              <SectionCard title="색상 팔레트" icon="color_wheel" bodyClassName="space-y-2">
                <ColorRow label="강조" value={spec.palette.accent} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, accent: c } }))} />
                <ColorRow label="마우스를 올렸을 때" value={spec.palette.hover} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, hover: c } }))} />
                <ColorRow label="대사 텍스트" value={spec.palette.text} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, text: c } }))} />
                <ColorRow label="UI 텍스트" value={spec.palette.interfaceText} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, interfaceText: c } }))} />
                <ColorRow label="메인 메뉴 글자" value={spec.palette.mainMenuText} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, mainMenuText: c } }))} />
                <ColorRow label="게이지 배경" value={spec.palette.muted} onChange={(c) => updateSpec((s) => ({ ...s, palette: { ...s.palette, muted: c } }))} />
              </SectionCard>
            )}

            {section === "textbox" && (
              <>
                <SectionCard title="위치와 크기" icon="layout" bodyClassName="space-y-2.5">
                  <RangeRow label="세로 위치" value={Math.round((spec.resolution.height-spec.textbox.height-spec.textbox.marginBottom)*spec.textbox.yalign)} min={0} max={Math.max(0,spec.resolution.height-spec.textbox.height-spec.textbox.marginBottom)} onChange={v=>updateSpec(s=>({...s,textbox:{...s.textbox,yalign:v/Math.max(1,s.resolution.height-s.textbox.height-s.textbox.marginBottom)}}))}/>
                  <RangeRow label="대사창 높이" value={spec.textbox.height} min={100} max={Math.max(100,spec.resolution.height-spec.textbox.marginBottom)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, height: v } }))} />
                  <RangeRow label="좌우 바깥 여백" value={spec.textbox.marginX} min={0} max={maxPx(240)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, marginX: v } }))} />
                  <RangeRow label="하단 여백" value={spec.textbox.marginBottom} min={0} max={maxPx(100)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, marginBottom: v } }))} />
                  <RangeRow label="안쪽 여백 (위)" value={spec.textbox.paddingTop} min={8} max={maxPx(140)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, paddingTop: v } }))} />
                  <RangeRow label="안쪽 여백 (좌)" value={spec.textbox.paddingLeft} min={12} max={maxPx(360)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, paddingLeft: v } }))} />
                  <RangeRow label="안쪽 여백 (우)" value={spec.textbox.paddingRight} min={12} max={maxPx(360)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, paddingRight: v } }))} />
                </SectionCard>
                <SectionCard title="배경 채우기" icon="color_wheel" bodyClassName="space-y-2 [&>div:first-child]:pt-0 [&>div:first-child]:border-t-0">
                  <BackgroundControls title="채우기 방식" bg={spec.textbox.background} onChange={(bg) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, background: bg } }))} />
                </SectionCard>
                <details className="ui-section-card">
                  <summary className="ui-section-header cursor-pointer">테두리와 그림자</summary>
                  <div className="ui-section-body space-y-2.5">
                    <RangeRow label="모서리 둥글기" value={spec.textbox.borderRadius} min={0} max={maxPx(48)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, borderRadius: v } }))} />
                    <RangeRow label="테두리 두께" value={spec.textbox.borderWidth} min={0} max={maxPx(12)} onChange={(v) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, borderWidth: v } }))} />
                    <label className="flex items-center justify-between gap-2">
                      <span>테두리 종류</span>
                      <select
                        value={spec.textbox.borderStyle}
                        onChange={(e) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, borderStyle: e.target.value as GuiBorderStyle } }))}
                        className="h-[24px] px-1.5 text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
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
                        className="h-[24px] px-1.5 text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                      >
                        {PATTERN_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                      </select>
                    </label>
                    <label className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={spec.textbox.shadow.enabled} onChange={(e) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, shadow: { ...s.textbox.shadow, enabled: e.target.checked } } }))} />
                        그림자
                      </span>
                      {spec.textbox.shadow.enabled && (
                        <input type="number" min={0} max={maxPx(36)} value={spec.textbox.shadow.blur} onChange={(e) => updateSpec((s) => ({ ...s, textbox: { ...s.textbox, shadow: { ...s.textbox.shadow, blur: Number(e.target.value) || 0 } } }))} className="w-16 h-[22px] px-1.5 font-mono tabular-nums text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]" />
                      )}
                    </label>
                  </div>
                </details>
              </>
            )}

            {section === "namebox" && (
              <SectionCard title="이름표 위치와 스타일" icon="tag_blue" bodyClassName="space-y-2.5">
                <RangeRow label="이름표 가로 위치" value={spec.namebox.xOffset} min={0} max={spec.resolution.width-100} onChange={(v) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, xOffset: v } }))} />
                <RangeRow label="이름표 세로 위치" value={spec.namebox.yOffset} min={-spec.resolution.height} max={spec.resolution.height} onChange={(v) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, yOffset: v } }))} />
                <ColorRow label="이름 글자색" value={spec.namebox.color} onChange={(c) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, color: c } }))} />
                <RangeRow label="모서리 둥글기" value={spec.namebox.borderRadius} min={0} max={maxPx(36)} onChange={(v) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, borderRadius: v } }))} />
                <BackgroundControls bg={spec.namebox.background} onChange={(bg) => updateSpec((s) => ({ ...s, namebox: { ...s.namebox, background: bg } }))} />
              </SectionCard>
            )}

            {section === "font" && (
              <SectionCard
                title="글꼴과 타이포그래피"
                icon="page_code"
                right={
                  <>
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
                      + 추가
                    </button>
                  </>
                }
                bodyClassName="space-y-2.5"
              >
                <label className="block space-y-1">
                  <span>공통 글꼴 (대사·이름·메뉴)</span>
                  <input
                    list="gui-project-fonts"
                    value={spec.typography.textFont}
                    onChange={(e) => updateSpec((s) => ({ ...s, typography: { ...s.typography, textFont: e.target.value, nameFont: e.target.value, interfaceFont: e.target.value } }))}
                    className="w-full h-[24px] px-1.5 font-mono text-[10.5px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                  />
                  <datalist id="gui-project-fonts">
                    <option value="DejaVuSans.ttf" />
                    <option value="SourceHanSansLite.ttf" />
                    {projectFonts.map((f) => <option key={f} value={f} />)}
                  </datalist>
                </label>
                <RangeRow label="대사 글자 크기" value={spec.typography.textSize} min={14} max={maxPx(44)} onChange={(v) => updateSpec((s) => ({ ...s, typography: { ...s.typography, textSize: v } }))} />
                <RangeRow label="이름 글자 크기" value={spec.typography.nameSize} min={14} max={maxPx(48)} onChange={(v) => updateSpec((s) => ({ ...s, typography: { ...s.typography, nameSize: v } }))} />
                <RangeRow label="줄간격 배율" value={spec.typography.lineHeight} min={1} max={2.2} step={0.05} unit="×" onChange={(v) => updateSpec((s) => ({ ...s, typography: { ...s.typography, lineHeight: v } }))} />
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={spec.typography.textShadow.enabled} onChange={(e) => updateSpec((s) => ({ ...s, typography: { ...s.typography, textShadow: { ...s.typography.textShadow, enabled: e.target.checked } } }))} />
                  <span>텍스트 그림자 / 외곽선</span>
                </label>
              </SectionCard>
            )}

            {section === "choice" && (
              <>
                <SectionCard title="위치와 크기" icon="layout" bodyClassName="space-y-2.5">
                  <RangeRow label="가로 위치" value={spec.choice.x??spec.resolution.width/2} min={0} max={spec.resolution.width} onChange={v=>updateSpec(s=>({...s,choice:{...s.choice,x:v}}))}/>
                  <RangeRow label="세로 위치" value={spec.choice.y??spec.resolution.height/2} min={0} max={spec.resolution.height} onChange={v=>updateSpec(s=>({...s,choice:{...s.choice,y:v}}))}/>
                  <RangeRow label="선택지 너비" value={spec.choice.width} min={300} max={spec.resolution.width - 80} onChange={(v) => updateSpec((s) => ({ ...s, choice: { ...s.choice, width: v } }))} />
                  <RangeRow label="선택지 간격" value={spec.choice.spacing} min={0} max={maxPx(48)} onChange={(v) => updateSpec((s) => ({ ...s, choice: { ...s.choice, spacing: v } }))} />
                </SectionCard>
                <SectionCard title="기본 상태" icon="color_wheel" bodyClassName="space-y-2 [&>div:nth-child(2)]:pt-2">
                  <ColorRow label="글자색" value={spec.choice.idle.textColor} onChange={(c) => updateSpec((s) => ({ ...s, choice: { ...s.choice, idle: { ...s.choice.idle, textColor: c } } }))} />
                  <BackgroundControls bg={spec.choice.idle.background} onChange={(bg) => updateSpec((s) => ({ ...s, choice: { ...s.choice, idle: { ...s.choice.idle, background: bg } } }))} />
                </SectionCard>
                <SectionCard title="강조(호버) 상태" icon="wand" bodyClassName="space-y-2">
                  <ColorRow label="글자색" value={spec.choice.hover.textColor} onChange={(c) => updateSpec((s) => ({ ...s, choice: { ...s.choice, hover: { ...s.choice.hover, textColor: c } } }))} />
                  <BackgroundControls bg={spec.choice.hover.background} onChange={(bg) => updateSpec((s) => ({ ...s, choice: { ...s.choice, hover: { ...s.choice.hover, background: bg } } }))} />
                </SectionCard>
              </>
            )}

            {section === "quick" && (
              <SectionCard title="하단 빠른 메뉴" icon="application_view_columns" bodyClassName="space-y-2.5">
                <RangeRow label="글자 크기" value={spec.quickMenu.fontSize} min={10} max={maxPx(36)} onChange={v=>updateSpec(s=>({...s,quickMenu:{...s.quickMenu,fontSize:v}}))} />
                <ColorRow label="기본 글자색" value={spec.quickMenu.idleColor} onChange={v=>updateSpec(s=>({...s,quickMenu:{...s.quickMenu,idleColor:v}}))} />
                <ColorRow label="선택한 글자색" value={spec.quickMenu.selectedColor} onChange={v=>updateSpec(s=>({...s,quickMenu:{...s.quickMenu,selectedColor:v}}))} />
                <RangeRow label="모서리 둥글기" value={spec.quickMenu.borderRadius} min={0} max={maxPx(24)} onChange={v=>updateSpec(s=>({...s,quickMenu:{...s.quickMenu,borderRadius:v}}))} />
              </SectionCard>
            )}

            {section === "notify" && (
              <SectionCard title="알림 토스트" icon="information" bodyClassName="space-y-2.5">
                <RangeRow label="가로 위치" value={spec.notify.x??18} min={0} max={spec.resolution.width} onChange={v=>updateSpec(s=>({...s,notify:{...s.notify,x:v}}))}/>
                <RangeRow label="세로 위치" value={spec.notify.y??45} min={0} max={spec.resolution.height} onChange={v=>updateSpec(s=>({...s,notify:{...s.notify,y:v}}))}/>
                <ColorRow label="알림 글자색" value={spec.notify.textColor} onChange={(c) => updateSpec((s) => ({ ...s, notify: { ...s.notify, textColor: c } }))} />
                <BackgroundControls bg={spec.notify.background} onChange={(bg) => updateSpec((s) => ({...s, notify: {...s.notify, background: bg}}))} />
              </SectionCard>
            )}

            {section === "menu" && (
              <>
                <SectionCard title="메뉴 배치" icon="layout" bodyClassName="space-y-2.5">
                  <RangeRow label="메뉴 가로 위치" value={spec.overlays.navigationXpos} min={0} max={spec.resolution.width-160} onChange={v=>updateSpec(s=>({...s,overlays:{...s.overlays,navigationXpos:v}}))} />
                  <RangeRow label="항목 간격" value={spec.overlays.navigationSpacing} min={0} max={maxPx(60)} onChange={v=>updateSpec(s=>({...s,overlays:{...s.overlays,navigationSpacing:v}}))} />
                </SectionCard>
                <SectionCard
                  title={screen === "game_menu" ? "게임 메뉴 배경" : "메인 메뉴 배경"}
                  icon="color_wheel"
                  bodyClassName="[&>div:first-child]:pt-0 [&>div:first-child]:border-t-0"
                >
                  <BackgroundControls title="배경 채우기" bg={screen === "game_menu" ? spec.overlays.gameMenu : spec.overlays.mainMenu} onChange={bg=>updateSpec(s=>({...s,overlays:{...s.overlays,[screen==="game_menu"?"gameMenu":"mainMenu"]:bg}}))}/>
                </SectionCard>
                {screen === "game_menu" && (
                  <SectionCard title="내용 영역 프레임" icon="images" bodyClassName="[&>div:first-child]:pt-0 [&>div:first-child]:border-t-0">
                    <BackgroundControls title="프레임 채우기" bg={spec.frame.background} onChange={(bg) => updateSpec((s) => ({ ...s, frame: { ...s.frame, background: bg } }))} />
                  </SectionCard>
                )}
              </>
            )}

            {section === "slots" && (
              <SectionCard title="이미지 / SVG 슬롯" icon="images" bodyClassName="space-y-2.5">
                <p className="text-[10.5px] ui-muted leading-snug">
                  요소마다 CSS, 이미지 파일 또는 SVG 코드를 지정합니다
                </p>
                <button
                  type="button"
                  className="win98-btn-compact w-full justify-center !min-h-[24px] !px-2 text-[11px]"
                  onClick={() => batchInputRef.current?.click()}
                  title="textbox.png, namebox.png 등 여러 파일을 파일명에 맞춰 자동 배치"
                >
                  <SilkIcon name="add_photo" size={12} />
                  <span>이미지 일괄 가져오기…</span>
                </button>

                <label className="block space-y-1">
                  <span className="font-semibold">화면 요소</span>
                  <select
                    value={selectedSlot}
                    onChange={(e) => setSelectedSlot(e.target.value as GuiSlotId)}
                    className="w-full h-[26px] px-1.5 text-[11px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
                  >
                    {GUI_SLOT_META.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({spec.slotOverrides[m.id]?.mode ?? "css"})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="text-[10px] ui-muted font-mono px-1.5 py-1 rounded bg-[var(--ui-chrome-bg)] border border-[var(--ui-border)]">
                  {selectedSlotMeta.relPath}
                </div>

                <div className="ui-segmented w-full">
                  {(
                    [
                      ["css", "CSS 생성"],
                      ["image", "이미지 파일"],
                      ["svg", "SVG 코드"],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className="flex-1 text-[10px] !px-1"
                      aria-pressed={selectedSlotOv.mode === mode}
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
                  <div className="space-y-1.5 p-2 rounded border border-[var(--ui-border)] bg-[var(--ui-chrome-bg)]">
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
                      <span>이미지 파일 선택…</span>
                    </button>
                    {isSafeGuiImageUrl(selectedSlotOv.imageDataUrl) && (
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
                          className="win98-plain-btn px-1.5 py-0.5 text-[9.5px] border border-[var(--ui-border)] rounded bg-[var(--ui-chrome-bg)] hover:bg-[var(--ui-hover-bg)]"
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
                      aria-label="SVG 코드"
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
                    onClick={() => changeScreen("assets")}
                  >
                    <SilkIcon name="images" size={12} />
                    <span>이미지 분할선 편집</span>
                  </button>
                )}
              </SectionCard>
            )}

            </fieldset>
          </div>
        </aside>
        </div>,
        slots.asset_inspector,
      )}

      {/* Docked 16:9 Interactive Preview Stage */}
      {slots.asset_stage && createPortal(
        <div
          className={`gui-studio flex flex-col flex-1 w-full h-full min-h-0 min-w-0 bg-[var(--ui-bg)] ${stageHidden ? "hidden" : ""}`}
          onContextMenu={handleGuiContextMenu}
        >
        <main className="flex-1 min-w-0 min-h-0 flex flex-col">
          <GuiStagePreview dragEnabled={editing} key={projectIndex?.root_path ?? ""} viewMemory={stageView}
            spec={spec}
            section={section}
            screen={screen}
            onScreenChange={changeScreen}
            slicingSlot={selectedSlot}
            onSelectSliceSlot={slot=>{setSelectedSlot(slot);openSection("slots")}}
            showToast={showToast}
            setShowToast={setShowToast}
            onUpdateSpec={updateSpec}
            onSelectPart={handleSelectPart}
          />
        </main>
        </div>,
        slots.asset_stage,
      )}

      {/* Docked Bidirectional CSS / Ren'Py Code Panel */}
      {slots.asset_code && createPortal(
        <div
          className="gui-studio flex flex-col flex-1 w-full h-full min-h-0 min-w-0 bg-[var(--ui-bg)]"
          onContextMenu={handleGuiContextMenu}
        >
          <section className="gui-code-panel flex-1 w-full flex flex-col bg-[var(--ui-surface)] min-h-0">
            <div className="shrink-0 flex items-center gap-1 px-2 py-1.5 border-b border-[var(--ui-border)] [background:var(--ui-subbar-bg)]">
              {(
                [
                  ["css", "CSS"],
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
              {rightTab==="css"&&!editing&&<pre className="p-2 text-xs overflow-auto h-full">{activeGuiCss}</pre>}
              {rightTab === "css" && editing && (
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
        </div>,
        slots.asset_code,
      )}
    </>
  );
}
