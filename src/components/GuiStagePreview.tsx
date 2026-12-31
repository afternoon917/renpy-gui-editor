import {boxTop,position,type DragKind} from "../lib/guiPosition";
import { type CSSProperties, useMemo, useEffect, useRef, useState } from "react";
import { assetUrl, downloadBlobOrSave } from "../lib/api";
import { isImeComposing } from "../lib/a11y";
import { getCssZoomFactor } from "../lib/uiScale";
import {
  backgroundToCss,
  computeContrastRatio,
  getEffectiveSlotBorders,
  GUI_SLOT_META,
  isSafeGuiImageUrl,
  sanitizeSvgCode,
  SLOT_BORDER_KEYS,
} from "../lib/guiDesign";
import { renderOverlayCanvas, motifBackground, base64ToBytes, cropMockupToSlotImage, renderAllGuiSkinPngs } from "../lib/guiSkinRenderer";
import { useEditorStore } from "../store/editorStore";
import { useBench } from "../store/workbench";
import type {
  GeneratedGuiAsset,
  GuiBackgroundSpec,
  GuiBorderStyle,
  GuiPatternKind,
  GuiShadowSpec,
  GuiSlotId,
  GuiThemeSpec,
} from "../lib/types";
import { GuiNineSliceEditor } from "./GuiNineSliceEditor";
import { SilkIcon } from "./SilkIcon";

export type InspectorSection = "textbox" | "namebox" | "font" | "choice" | "quick" | "notify" | "menu" | "colors" | "slots";
export type GuiPreviewScreen = "dialogue" | "choice" | "main_menu" | "game_menu" | "assets";
export type GuiBgMode = "scene" | "night" | "day" | "checker";

export function shadowCss(sh: GuiShadowSpec): string | undefined {
  if (!sh.enabled) return undefined;
  return `${sh.x}px ${sh.y}px ${sh.blur}px ${sh.color}`;
}

export function borderCss(width: number, style: GuiBorderStyle, color: string): string {
  if (width <= 0 || style === "none") return "none";
  return `${width}px ${style} ${color}`;
}

export function patternBgCss(pattern: GuiPatternKind, accentColor: string): string | undefined {
  switch (pattern) {
    case "glass":
      return "linear-gradient(180deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0) 48%)";
    case "scanlines":
      return "repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 4px)";
    case "dots":
      return "radial-gradient(rgba(255,255,255,0.18) 1px, transparent 1px)";
    case "corner-frame":
      return [
        `linear-gradient(${accentColor}, ${accentColor}) top 5px left 5px / 14px 2px no-repeat`,
        `linear-gradient(${accentColor}, ${accentColor}) top 5px left 5px / 2px 14px no-repeat`,
        `linear-gradient(${accentColor}, ${accentColor}) top 5px right 5px / 14px 2px no-repeat`,
        `linear-gradient(${accentColor}, ${accentColor}) top 5px right 5px / 2px 14px no-repeat`,
        `linear-gradient(${accentColor}, ${accentColor}) bottom 5px left 5px / 14px 2px no-repeat`,
        `linear-gradient(${accentColor}, ${accentColor}) bottom 5px left 5px / 2px 14px no-repeat`,
        `linear-gradient(${accentColor}, ${accentColor}) bottom 5px right 5px / 14px 2px no-repeat`,
        `linear-gradient(${accentColor}, ${accentColor}) bottom 5px right 5px / 2px 14px no-repeat`,
      ].join(", ");
    case "double-line":
      return `inset 0 0 0 4px transparent, inset 0 0 0 5px ${accentColor}66`;
    default:
      return undefined;
  }
}

export function getSlotVisualUrl(spec: GuiThemeSpec, slotId: GuiSlotId): string | null {
  const ov = spec.slotOverrides[slotId];
  if (!ov || ov.mode === "css") return null;
  if (ov.mode === "image" && isSafeGuiImageUrl(ov.imageDataUrl)) return ov.imageDataUrl;
  if (ov.mode === "svg" && ov.svgCode) {
    const meta = GUI_SLOT_META.find((m) => m.id === slotId);
    const sz = meta?.getDefaultSize(spec) ?? { width: 600, height: 120 };
    const safe = sanitizeSvgCode(ov.svgCode, sz.width, sz.height);
    if (safe.ok) return safe.dataUrl;
  }
  return null;
}

// 움직이지 않은 결과(position(…, 0, 0))와 비교해 효과가 없는 조작은 기록하지 않습니다.
const isSameSpec = (a: GuiThemeSpec, b: GuiThemeSpec) => JSON.stringify(a) === JSON.stringify(b);

export function computeSurfaceStyle(
  spec: GuiThemeSpec,
  slotId: GuiSlotId,
  bg: GuiBackgroundSpec,
  borderW: number,
  borderStyle: GuiBorderStyle,
  borderColor: string,
  borderRadius: number,
  shadow: GuiShadowSpec,
  pattern: GuiPatternKind,
  scale = 1,
): CSSProperties {
  const overrideUrl = getSlotVisualUrl(spec, slotId);
  const meta = GUI_SLOT_META.find((m) => m.id === slotId);
  if (overrideUrl) {
    if (meta?.isNineSlice) {
      const [bl, bt, br, bb] = getEffectiveSlotBorders(spec, slotId);
      return {
        borderStyle: "solid",
        borderWidth: `${Math.max(4, Math.round(bt * scale))}px ${Math.max(4, Math.round(br * scale))}px ${Math.max(4, Math.round(bb * scale))}px ${Math.max(4, Math.round(bl * scale))}px`,
        borderImageSource: `url("${overrideUrl}")`,
        borderImageSlice: `${bt} ${br} ${bb} ${bl} fill`,
        borderImageRepeat: "stretch",
        boxShadow: shadowCss(shadow),
      };
    }
    return {
      backgroundImage: `url("${overrideUrl}")`,
      backgroundSize: "100% 100%",
      backgroundRepeat: "no-repeat",
      border: "none",
      boxShadow: shadowCss(shadow),
    };
  }
  const motif = motifBackground(pattern, borderColor);
  const pat = motif ?? patternBgCss(pattern, borderColor);
  const baseBg = backgroundToCss(bg);
  const isDots = pattern === "dots";
  const isDouble = pattern === "double-line";
  const isCorner = pattern === "corner-frame";
  const bgLayer = baseBg.startsWith("linear-gradient") ? baseBg : `linear-gradient(${baseBg}, ${baseBg})`;
  return {
    ...(isCorner && pat
      ? { background: `${pat}, ${bgLayer}` }
      : {
          backgroundImage: pat && !isDouble ? `${pat}, ${bgLayer}` : baseBg.startsWith("linear-gradient") ? baseBg : "none",
          backgroundColor: !baseBg.startsWith("linear-gradient") ? baseBg : undefined,
          backgroundSize: motif ? "100% 100%, auto" : isDots ? "12px 12px, auto" : undefined,
        }),
    border: borderCss(Math.max(0, borderW * scale), borderStyle, borderColor),
    borderRadius: Math.max(0, borderRadius * scale),
    boxShadow: [isDouble ? pat : undefined, shadowCss(shadow)].filter(Boolean).join(", ") || undefined,
  };
}

/** 창 최대화·배치 변경으로 다시 마운트되어도 유지할 보기 상태 */
export interface GuiStageViewState {
  bgMode: GuiBgMode;
  zoom: number;
  pan: { x: number; y: number };
  mockupUrl: string | null;
  mockupOpacity: number;
  showAssetGuides: boolean;
}

interface GuiStagePreviewProps {
  viewMemory: { current: GuiStageViewState | null };
  dragEnabled:boolean;
  section:InspectorSection;
  spec: GuiThemeSpec;
  screen: GuiPreviewScreen;
  onScreenChange: (s: GuiPreviewScreen) => void;
  onUpdateSpec: (updater: (prev: GuiThemeSpec) => GuiThemeSpec, continuing?: boolean) => void;
  onSelectPart: (inspectorTab: InspectorSection, selector: string) => void;
  showToast: boolean;
  setShowToast: (show:boolean)=>void;
  slicingSlot: GuiSlotId;
  onSelectSliceSlot: (slotId: GuiSlotId) => void;
}

export function GuiStagePreview({
  spec:base,dragEnabled,section,viewMemory,
  screen,
  onScreenChange,
  onUpdateSpec,
  onSelectPart, showToast, setShowToast, slicingSlot, onSelectSliceSlot:setSlicingSlot,
}: GuiStagePreviewProps) {
  const { projectIndex, sceneState, setStatus } = useEditorStore();
  const [bgMode, setBgMode] = useState<GuiBgMode>(viewMemory.current?.bgMode ?? "scene");
  const [draft,preview]=useState<GuiThemeSpec|null>(null)
  const spec=draft??base
  const [zoom,setZoom]=useState(viewMemory.current?.zoom ?? 1)
  const [pan,setPan]=useState(viewMemory.current?.pan ?? {x:0,y:0})
  const panStart=useRef<{x:number;y:number}|null>(null)
  const [selected,select]=useState<DragKind>("textbox")
  const adjust=useRef<GuiThemeSpec|null>(null)
  const [hoverChoiceIdx, setHoverChoiceIdx] = useState<number | null>(null);
  const [mockupUrl, setMockupUrl] = useState<string | null>(viewMemory.current?.mockupUrl ?? null);
  const [mockupOpacity, setMockupOpacity] = useState(viewMemory.current?.mockupOpacity ?? 0.42);

  const [focusChoice, setFocusChoice] = useState(false);
  const [dragInfo, setDragInfo] = useState<string | null>(null);
  const [assets, setAssets] = useState<GeneratedGuiAsset[]>([]);
  const [renderingAssets, setRenderingAssets] = useState(false);

  const [assetErrors, setAssetErrors] = useState<string[]>([]);
  const [showAssetGuides, setShowAssetGuides] = useState(viewMemory.current?.showAssetGuides ?? true);
  useEffect(() => {
    viewMemory.current = { bgMode, zoom, pan, mockupUrl, mockupOpacity, showAssetGuides };
  }, [viewMemory, bgMode, zoom, pan, mockupUrl, mockupOpacity, showAssetGuides]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidthPx, setStageWidthPx] = useState(720);
  const mockupInputRef = useRef<HTMLInputElement | null>(null);

  const dragStateRef = useRef<{
    kind: DragKind;
    startX: number;
    startY: number;
    moved?: boolean;
    orig: GuiThemeSpec;
  } | null>(null);

  const W = spec.resolution.width;
  const H = spec.resolution.height;
  const mainOverlay = useMemo(() => {
    if (screen !== "main_menu") return "";
    return getSlotVisualUrl(spec, "main_menu_overlay") ??
      renderOverlayCanvas(960, Math.round(960 * H / W), spec.overlays.mainMenu, "main",
        spec.frame.pattern, spec.palette.accent).toDataURL();
  }, [screen, W, H, spec.overlays.mainMenu, spec.frame.pattern, spec.palette.accent, spec.slotOverrides.main_menu_overlay]);
  const scale = stageWidthPx / W;

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 100) setStageWidthPx(entry.contentRect.width);
      }
    });
    ro.observe(el);
    setStageWidthPx(el.clientWidth || 720);
    return () => ro.disconnect();
  }, [screen]);

  const visualRenderKey = useMemo(() => {
    const strippedOverrides = Object.fromEntries(
      Object.entries(spec.slotOverrides).map(([k, v]) => [k, { ...v, borders: undefined }]),
    );
    return JSON.stringify({ ...spec, slotOverrides: strippedOverrides });
  }, [spec]);
  const latestSpecRef = useRef(spec);
  latestSpecRef.current = spec;

  // Regenerate 21+ PNGs when viewing asset sheet (border-only edits update guides without full re-render)
  useEffect(() => {
    if (screen !== "assets") return;
    let alive = true;
    setRenderingAssets(true);
    const t = window.setTimeout(() => {
      const errors: string[] = [];
      void renderAllGuiSkinPngs(latestSpecRef.current, (_, message) => errors.push(message))
        .then((list) => {
          if (!alive) return;
          setAssets(list);
          setAssetErrors(errors);
        })
        .catch(() => {})
        .finally(() => {
          if (alive) setRenderingAssets(false);
        });
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [visualRenderKey, screen]);

  function cancel(){
    dragStateRef.current=null;panStart.current=null;adjust.current=null;preview(null);setDragInfo(null)
  }
  useEffect(()=>{
    const selectedPart:Partial<Record<InspectorSection,DragKind>>={textbox:"textbox",font:"dialogue-move",namebox:"namebox-move",choice:"choice",notify:"notify",menu:"nav-x"}
    const kind=selectedPart[section]
    if(kind)select(kind)
  },[section,dragEnabled])
  const viewKey=screen+dragEnabled
  const lastViewKey=useRef(viewKey)
  useEffect(()=>{
    cancel()
    if(lastViewKey.current===viewKey)return
    lastViewKey.current=viewKey
    setZoom(1);setPan({x:0,y:0})
  },[viewKey])
  useEffect(()=>{
    const esc=(e:KeyboardEvent)=>{
      if(e.key!=="Escape"||isImeComposing(e)||!(dragStateRef.current||panStart.current))return
      // 끄는 중의 Esc는 끌기만 취소하고, 창 최대화 해제 등 전역 단축키로 넘기지 않습니다.
      e.preventDefault();e.stopImmediatePropagation()
      cancel()
    }
    window.addEventListener("keydown",esc,true)
    return ()=>window.removeEventListener("keydown",esc,true)
  },[])
  const beginDrag=(kind:DragKind)=>(e:React.PointerEvent<HTMLElement>)=>{
    if(e.button!==0)return
    select(kind)
    if(!dragEnabled)return
    e.stopPropagation()
    stageRef.current?.focus({preventScroll:true})
    const node=e.target instanceof Element?e.target:e.currentTarget
    node.setPointerCapture(e.pointerId)
    dragStateRef.current={kind,startX:e.clientX,startY:e.clientY,orig:base}
  }
  const onStagePointerMove=(e:React.PointerEvent<HTMLDivElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect()
    const z=getCssZoomFactor()
    if(panStart.current){
      const x=(rect.width/z)*(1-1/zoom)/2,y=(rect.height/z)*(1-1/zoom)/2
      setPan({x:Math.min(x,Math.max(-x,e.clientX/z-panStart.current.x)),y:Math.min(y,Math.max(-y,e.clientY/z-panStart.current.y))});return
    }
    const ds=dragStateRef.current
    if(!ds||!dragEnabled)return
    const dx=(e.clientX-ds.startX)/rect.width*W,dy=(e.clientY-ds.startY)/rect.height*H
    if(!ds.moved&&Math.hypot(dx,dy)<3)return
    ds.moved=true
    const snap=(v:number)=>e.shiftKey?Math.round(v/10)*10:Math.round(v)
    const {next,info}=position(ds.orig,ds.kind,snap(dx),snap(dy))
    preview(next);adjust.current=next;setDragInfo(info)
  }
  const endDrag=()=>{
    const next=adjust.current,ds=dragStateRef.current
    if(next&&dragEnabled&&ds?.orig===base&&!isSameSpec(next,position(base,ds.kind,0,0).next))onUpdateSpec(()=>next)
    cancel()
  }
  const handleMockupFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setMockupUrl(reader.result);
        setStatus(`시안 로드됨: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const autoCropFromMockup = async () => {
    if (!mockupUrl) return;
    try {
      const tbTop = Math.max(0, boxTop(spec) / H);
      const tbH = Math.min(1 - tbTop, (spec.textbox.height + spec.textbox.marginBottom) / H);
      const tbCrop = await cropMockupToSlotImage(
        mockupUrl,
        { x: 0, y: tbTop, w: 1, h: tbH },
        W,
        Math.round(spec.textbox.height + spec.textbox.marginBottom),
      );
      onUpdateSpec((prev) => ({
        ...prev,
        slotOverrides: {
          ...prev.slotOverrides,
          textbox: {
            mode: "image",
            imageDataUrl: tbCrop.dataUrl,
            imageFileName: "mockup_textbox_crop.png",
            naturalWidth: tbCrop.width,
            naturalHeight: tbCrop.height,
          },
        },
      }));
      setStatus("시안에서 대사창 영역을 추출해 적용했습니다.");
    } catch {
      setStatus("시안 영역 자르기에 실패했습니다.");
    }
  };

  const bgImg = assetUrl(sceneState?.background_path, projectIndex?.game_path);
  const sampleChar = sceneState?.characters.find((c) => c.image_path) ?? null;
  const charUrl = assetUrl(sampleChar?.image_path, projectIndex?.game_path);

  const contrast = computeContrastRatio(spec.palette.text, spec.textbox.background);
  const screenTabs: { id: GuiPreviewScreen; label: string }[] = [
    { id: "dialogue", label: "대사 화면" },
    { id: "choice", label: "선택지" },
    { id: "main_menu", label: "메인 메뉴" },
    { id: "game_menu", label: "게임 메뉴" },
    { id: "assets", label: "이미지 분할" },
  ];

  const renderStageBg = () => {
    if (bgMode === "night") {
      return <div className="absolute inset-0 bg-gradient-to-b from-[#0f172a] via-[#1e293b] to-[#090d16]" />;
    }
    if (bgMode === "day") {
      return <div className="absolute inset-0 bg-gradient-to-b from-[#dbeafe] via-[#fef3c7] to-[#fde68a]" />;
    }
    if (bgMode === "checker") {
      return (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(45deg, #334155 25%, #1e293b 25%), linear-gradient(-45deg, #334155 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #334155 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)",
            backgroundSize: "24px 24px",
            backgroundPosition: "0 0, 0 12px, 12px -12px, -12px 0",
          }}
        />
      );
    }
    return bgImg ? (
      <img src={bgImg} alt="bg" draggable={false} className="absolute inset-0 w-full h-full object-cover" />
    ) : (
      <div className="absolute inset-0 bg-gradient-to-br from-[#1b2845] via-[#274060] to-[#0f172a]" />
    );
  };

  const sheet = useRef<HTMLDivElement>(null);
  const activeSliceAsset = assets.find((a) => a.slotId === slicingSlot);

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--ui-canvas-bg)]">
      {/* Top 5-screen tabs + scene controls */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-[var(--ui-border)] bg-[var(--ui-chrome-bg)]">
        <div role="tablist" aria-label="GUI 미리보기 화면" className="ui-segmented">
          {screenTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={screen === t.id}
              onClick={() => onScreenChange(t.id)}
              className="text-[11px]"
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 ml-auto text-[10.5px]">
          {screen === "dialogue" &&
            dragEnabled &&
            (section === "colors" || section === "textbox" || section === "font" || section === "namebox") && (
              <span
                className={`ui-status-pill font-mono ${contrast.ratio < 4.5 ? "is-warn" : "is-neutral"}`}
                title="대사 텍스트·배경 명도 대비율 (권장 4.5:1 이상)"
              >
                대비 {contrast.ratio}:1
              </span>
            )}

          {screen !== "assets" && (
            <>
              <span className="ui-divider-v" aria-hidden="true" />
              {screen === "dialogue" && (
                <button
                  type="button"
                  className={`win98-btn-compact ${showToast ? "is-active" : ""}`}
                  aria-pressed={showToast}
                  onClick={() => setShowToast(!showToast)}
                >
                  {showToast ? "알림 숨기기" : "알림 보기"}
                </button>
              )}
              {screen === "choice" && (
                <button
                  type="button"
                  className={`win98-btn-compact ${focusChoice ? "is-active" : ""}`}
                  aria-pressed={focusChoice}
                  onClick={() => setFocusChoice(!focusChoice)}
                >
                  {focusChoice ? "기본 보기" : "강조 상태 보기"}
                </button>
              )}
              <select
                aria-label="미리보기 배경 모드"
                value={bgMode}
                onChange={(e) => setBgMode(e.target.value as GuiBgMode)}
                className="h-[24px] px-2 text-[11px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border-strong)]"
              >
                <option value="scene">현재 씬</option>
                <option value="night">어두운 밤</option>
                <option value="day">밝은 낮</option>
                <option value="checker">투명 격자</option>
              </select>

              <input
                ref={mockupInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  handleMockupFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {screen === "assets" ? (
        <div ref={sheet} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div>
              <strong>생성할 PNG 이미지 ({assets.length}종)</strong>{" "}
              <span className="ui-muted">
                {renderingAssets ? "생성 중…" : "분홍 점선이 있는 이미지를 선택해 분할선을 조정하세요."}
              </span>
            </div>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showAssetGuides} onChange={(e) => setShowAssetGuides(e.target.checked)} />
              <span>분할선 표시</span>
            </label>
          </div>

          {assetErrors.length > 0 && (
            <div role="alert" className="text-[11px] text-[var(--ui-danger)]">
              {assetErrors.map((message) => (
                <div key={message}>{message} (기본 스타일로 대신 표시 중)</div>
              ))}
            </div>
          )}

          {activeSliceAsset && activeSliceAsset.slotId && activeSliceAsset.borders && (
            <div inert={!dragEnabled}><GuiNineSliceEditor
              label={activeSliceAsset.label}
              relPath={activeSliceAsset.relPath}
              imageUrl={activeSliceAsset.dataUrl}
              imageWidth={activeSliceAsset.width}
              imageHeight={activeSliceAsset.height}
              borders={getEffectiveSlotBorders(spec, activeSliceAsset.slotId)}
              onChange={(next, continuing) => {
                const sid = activeSliceAsset.slotId!;
                onUpdateSpec((prev) => ({
                  ...prev,
                  slotOverrides: {
                    ...prev.slotOverrides,
                    [sid]: {
                      mode: prev.slotOverrides[sid]?.mode ?? "css",
                      ...prev.slotOverrides[sid],
                      borders: next,
                    },
                  },
                }), continuing);
              }}
              onResetAuto={() => {
                const sid = activeSliceAsset.slotId!;
                onUpdateSpec((prev) => {
                  const next = { ...prev, slotOverrides: { ...prev.slotOverrides }, sourceDefines: { ...prev.sourceDefines } };
                  const cur = next.slotOverrides[sid];
                  if (cur) next.slotOverrides[sid] = { ...cur, borders: undefined };
                  // gui.rpy에서 읽은 분할선도 버려야 자동 계산 값이 됩니다.
                  delete next.sourceDefines[SLOT_BORDER_KEYS[sid] ?? ""];
                  return next;
                });
              }}
            /></div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2">
            {assets.map((asset) => {
              const isSelected = asset.slotId && asset.slotId === slicingSlot;
              const liveBorders = asset.slotId && asset.borders ? getEffectiveSlotBorders(spec, asset.slotId) : asset.borders;
              const [bl, bt, br, bb] = liveBorders ?? [0, 0, 0, 0];
              const canSlice = Boolean(asset.slotId && asset.borders);
              return (
                <div
                  key={asset.relPath}
                  className={`win98-inset p-2 space-y-1.5 bg-[var(--ui-surface)] ${
                    isSelected ? "ring-2 ring-[var(--ui-accent)]" : ""
                  }`}
                >
                  {canSlice ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSlicingSlot(asset.slotId!);
                        sheet.current?.scrollTo(0, 0);
                      }}
                      className="win98-plain-btn w-full text-left space-y-1.5 cursor-pointer block"
                    >
                      <div
                        className="relative h-[68px] flex items-center justify-center overflow-hidden border border-[var(--ui-border)]"
                        style={{
                          backgroundImage:
                            "linear-gradient(45deg, rgba(148,163,184,0.2) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.2) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.2) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.2) 75%)",
                          backgroundSize: "12px 12px",
                          backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0",
                        }}
                      >
                        <img src={asset.dataUrl} alt={asset.relPath} className="max-w-full max-h-full object-contain" />
                        {showAssetGuides && liveBorders && (
                          <div className="absolute inset-0 pointer-events-none">
                            <span className="absolute inset-y-0 border-l border-dashed border-pink-400" style={{ left: `${(bl / asset.width) * 100}%` }} />
                            <span className="absolute inset-y-0 border-l border-dashed border-pink-400" style={{ right: `${(br / asset.width) * 100}%` }} />
                            <span className="absolute inset-x-0 border-t border-dashed border-cyan-300" style={{ top: `${(bt / asset.height) * 100}%` }} />
                            <span className="absolute inset-x-0 border-t border-dashed border-cyan-300" style={{ bottom: `${(bb / asset.height) * 100}%` }} />
                          </div>
                        )}
                      </div>
                    </button>
                  ) : (
                    <div
                      className="relative h-[68px] flex items-center justify-center overflow-hidden border border-[var(--ui-border)]"
                      style={{
                        backgroundImage:
                          "linear-gradient(45deg, rgba(148,163,184,0.2) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.2) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.2) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.2) 75%)",
                        backgroundSize: "12px 12px",
                        backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0",
                      }}
                    >
                      <img src={asset.dataUrl} alt={asset.relPath} className="max-w-full max-h-full object-contain" />
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-1 text-[10px]">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{asset.label}</div>
                      <div className="font-mono ui-muted truncate">{asset.relPath}</div>
                      <div className="font-mono ui-muted">
                        {asset.width}×{asset.height} · {(asset.sizeBytes / 1024).toFixed(1)} KB
                      </div>
                    </div>
                    <button
                      type="button"
                      className="win98-plain-btn p-1 border border-[var(--ui-border)] rounded hover:bg-[var(--ui-hover-bg)] shrink-0"
                      title="개별 PNG 다운로드"
                      onClick={(e) => {
                        e.stopPropagation();
                        const bytes = base64ToBytes(asset.base64);
                        const blob = new Blob([bytes as BlobPart], { type: "image/png" });
                        const fname = asset.relPath.split("/").pop() ?? "skin.png";
                        void downloadBlobOrSave(blob, fname, "PNG 이미지", ["png"]);
                      }}
                    >
                      <SilkIcon name="disk" size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          className="relative flex-1 min-h-0 flex flex-col items-center justify-center pt-12 pb-12 px-4 overflow-hidden bg-[var(--ui-canvas-bg)]"
          style={{ containerType: "size" }}
        >
          {/* Floating opaque top-left canvas tool selector */}
          <div className="absolute top-2.5 left-2.5 z-30 ui-hud-pill !p-1">
            <div role="group" aria-label="캔버스 조작 모드" className="ui-segmented !border-0">
              <button
                type="button"
                className="!min-h-[26px] !min-w-[28px] !px-1.5"
                aria-label="탐색 모드"
                aria-pressed={!dragEnabled}
                onClick={() => useBench.setState({ editing: false })}
                title="탐색: 요소를 클릭해 속성 확인 · 확대 시 드래그로 화면 이동"
              >
                <SilkIcon name="pointer" size={14} />
              </button>
              <button
                type="button"
                className="!min-h-[26px] !min-w-[28px] !px-1.5"
                aria-label="편집 모드"
                aria-pressed={dragEnabled}
                onClick={() => useBench.setState({ editing: true })}
                title="편집: 캔버스에서 직접 드래그·방향키로 위치 조정"
              >
                <SilkIcon name="move" size={14} />
              </button>
            </div>
          </div>

          {/* Floating opaque top-right reference mockup overlay HUD */}
          <div
            role="group"
            aria-label="시안 겹쳐보기 도구"
            className="absolute top-2.5 right-2.5 z-30 ui-hud-pill !p-1 flex items-center gap-1 max-w-[calc(100%-96px)]"
          >
            {mockupUrl ? (
              <>
                <input
                  type="range"
                  aria-label="시안 투명도"
                  title="시안 투명도"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={mockupOpacity}
                  onChange={(e) => setMockupOpacity(Number(e.target.value))}
                  className="w-20 ml-1 shrink min-w-[44px]"
                />
                <span className="font-mono text-[10.5px] tabular-nums w-8 text-right pr-0.5 shrink-0">
                  {Math.round(mockupOpacity * 100)}%
                </span>
                <span className="ui-divider-v !h-4 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  className="win98-btn-compact !min-h-[26px] !min-w-[28px] !px-1.5 !border-0 shrink-0"
                  disabled={!dragEnabled}
                  aria-label="대사창 영역 자동 추출"
                  title={dragEnabled ? "시안에서 대사창 영역 자동 추출" : "편집 모드에서 대사창 영역 자동 추출"}
                  onClick={() => void autoCropFromMockup()}
                >
                  <SilkIcon name="wand" size={14} />
                </button>
                <button
                  type="button"
                  className="win98-btn-compact !min-h-[26px] !min-w-[28px] !px-1.5 !border-0 is-active shrink-0"
                  aria-label="시안 이미지 교체"
                  aria-pressed={true}
                  title="다른 시안 PNG로 교체"
                  onClick={() => mockupInputRef.current?.click()}
                >
                  <SilkIcon name="image" size={14} />
                </button>
                <button
                  type="button"
                  className="win98-btn-compact !min-h-[26px] !min-w-[26px] !px-1 !border-0 shrink-0"
                  aria-label="시안 제거"
                  title="시안 제거"
                  onClick={() => setMockupUrl(null)}
                >
                  <SilkIcon name="cross" size={13} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="win98-btn-compact !min-h-[26px] !min-w-[28px] !px-1.5 !border-0"
                aria-label="시안 겹쳐보기"
                aria-pressed={false}
                title="외부 시안 PNG 겹쳐보기 (트레이싱 가이드)"
                onClick={() => mockupInputRef.current?.click()}
              >
                <SilkIcon name="image" size={14} />
              </button>
            )}
          </div>

          <div className="w-full" style={{ maxWidth: `max(180px, calc((100cqh - 104px) * ${W / H}))` }}>
            <div
              ref={stageRef}
              onPointerMove={onStagePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={cancel}
              tabIndex={0}
              aria-label="게임 화면"
              data-select={dragEnabled&&!["quick","slots","colors"].includes(section)?selected:""}
              onPointerDown={e=>{
                if(zoom>1){const z=getCssZoomFactor();panStart.current={x:e.clientX/z-pan.x,y:e.clientY/z-pan.y};e.target instanceof Element&&e.target.setPointerCapture(e.pointerId)}
              }}
              onKeyDown={e=>{
                if(isImeComposing(e)||!dragEnabled||["quick","slots","colors"].includes(section)||!e.key.startsWith("Arrow")||e.ctrlKey||e.metaKey||e.altKey)return
                e.preventDefault();e.stopPropagation()
                const step=e.shiftKey?10:1
                const result=position(base,selected,e.key==="ArrowLeft"?-step:e.key==="ArrowRight"?step:0,e.key==="ArrowUp"?-step:e.key==="ArrowDown"?step:0)
                if(!isSameSpec(result.next,position(base,selected,0,0).next))onUpdateSpec(()=>result.next)
              }}
              style={{aspectRatio: W / H, touchAction: dragEnabled||zoom>1 ? "none" : "auto", transform:"translate("+pan.x+"px,"+pan.y+"px) scale("+zoom+")",cursor:zoom>1?"grab":undefined}}
              className="relative w-full overflow-hidden shadow-[0_10px_28px_rgba(15,23,42,0.28)] border border-[var(--ui-border-strong)] select-none"
            >
              {renderStageBg()}
              {dragInfo&&<div className="absolute inset-0 z-40 pointer-events-none border border-dashed border-cyan-300"><i className="absolute inset-y-0 left-1/2 border-l border-dashed border-cyan-300"/><i className="absolute inset-x-0 top-1/2 border-t border-dashed border-cyan-300"/></div>}

              {/* Character silhouette / sample sprite on dialogue & choice screens */}
              {(screen === "dialogue" || screen === "choice") && charUrl && (
                <img
                  src={charUrl}
                  alt="character"
                  draggable={false}
                  className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[84%] w-auto object-contain pointer-events-none drop-shadow-[0_12px_20px_rgba(0,0,0,0.45)]"
                />
              )}

              {/* Notify toast */}
              {showToast && screen === "dialogue" && (
                <div
                  data-drag="notify" onPointerDown={beginDrag("notify")}
                  onClick={() => onSelectPart("notify", ".notify")}
                  style={{
                    top:(spec.notify.y??45)*scale,
                    left:(spec.notify.x??18)*scale,
                    padding: `${6 * scale}px ${16 * scale}px`,
                    fontSize: Math.max(9, spec.typography.notifySize * scale),
                    color: spec.notify.textColor,
                    ...computeSurfaceStyle(
                      spec,
                      "notify",
                      spec.notify.background,
                      spec.notify.borderWidth,
                      spec.notify.borderWidth > 0 ? "solid" : "none",
                      spec.notify.borderColor,
                      spec.notify.borderRadius,
                      { enabled: false, x: 0, y: 0, blur: 0, color: "#000000" },
                      "none",
                      scale,
                    ),
                  }}
                  className="absolute cursor-pointer z-20"
                  title="클릭: 알림(.notify) 편집"
                >
                  저장되었습니다. (알림 예시)
                </div>
              )}

              {/* Dialogue screen */}
              {screen === "dialogue" && (
                <>
                  <div
                    data-drag="textbox" onPointerDown={beginDrag("textbox")}
                    onClick={() => onSelectPart("textbox", ".textbox")}
                    style={{
                      left: spec.textbox.marginX * scale,
                      right: spec.textbox.marginX * scale,
                      top: boxTop(spec) * scale,
                      height: spec.textbox.height * scale,
                      ...computeSurfaceStyle(
                        spec,
                        "textbox",
                        spec.textbox.background,
                        spec.textbox.borderWidth,
                        spec.textbox.borderStyle,
                        spec.textbox.borderColor,
                        spec.textbox.borderRadius,
                        spec.textbox.shadow,
                        spec.textbox.pattern,
                        scale,
                      ),
                    }}
                    className="absolute z-20 cursor-pointer"
                  >
                    {/* Top resize handle for textbox height */}
                    {dragEnabled && (
                      <div
                        data-drag="textbox-height" onPointerDown={beginDrag("textbox-height")} onClick={(e) => e.stopPropagation()}
                        title="위/아래로 드래그: 대사창 높이 조절 (Shift: 10px 스냅)"
                        className="absolute -top-1.5 inset-x-6 h-3 cursor-ns-resize flex items-center justify-center group z-40"
                      >
                        <span className="w-16 h-1 rounded-full bg-cyan-300/75 group-hover:bg-cyan-200 shadow" />
                      </div>
                    )}

                    {/* Dialogue Safe Area */}
                    <div
                      data-drag="dialogue-move" onPointerDown={beginDrag("dialogue-move")}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPart("font", ".dialogue");
                      }}
                      style={{
                        top: spec.textbox.paddingTop * scale,
                        left: spec.textbox.paddingLeft * scale,
                        right: spec.textbox.paddingRight * scale,
                        bottom: spec.textbox.paddingBottom * scale,
                        color: spec.palette.text,
                        fontSize: Math.max(9, spec.typography.textSize * scale),
                        lineHeight: spec.typography.lineHeight,
                        textAlign: spec.textbox.textAlign,
                        textShadow: shadowCss(spec.typography.textShadow),
                      }}
                      className={`absolute overflow-hidden ${dragEnabled ? "cursor-move outline outline-1 outline-dashed outline-emerald-400/55 hover:outline-emerald-300" : ""}`}
                      title="드래그: 대사 영역 위치 조절 · 클릭: 텍스트 스타일(.dialogue) 편집"
                    >
                      {sceneState?.dialogue_text
                        ? sceneState.dialogue_text.replace(/\{\/?[^}]+\}/g, "")
                        : "여기는 대사창 미리보기입니다. CSS와 비주얼 컨트롤이 실시간으로 동기화됩니다!"}

                      {dragEnabled && (
                        <span
                          data-drag="dialogue-width" onPointerDown={beginDrag("dialogue-width")} onClick={(e) => e.stopPropagation()}
                          title="좌/우 드래그: 대사 영역 너비 조절"
                          className="absolute right-0 inset-y-2 w-2 cursor-ew-resize bg-emerald-400/60 hover:bg-emerald-300 rounded-sm"
                        />
                      )}
                    </div>
                  </div>

                  {/* Namebox (draggable relative to textbox) */}
                  <div
                    data-drag="namebox-move" onPointerDown={beginDrag("namebox-move")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPart("namebox", ".namebox");
                    }}
                    style={{
                      left: spec.namebox.xOffset * scale,
                      top: (boxTop(spec) + spec.namebox.yOffset) * scale,
                      transform:"translateX("+(-spec.namebox.xalign*100)+"%)",
                      padding: `${spec.namebox.paddingY * scale}px ${spec.namebox.paddingX * scale}px`,
                      color: spec.namebox.color,
                      fontSize: Math.max(9, spec.typography.nameSize * scale),
                      fontWeight: 700,
                      textShadow: shadowCss(spec.typography.textShadow),
                      ...computeSurfaceStyle(
                        spec,
                        "namebox",
                        spec.namebox.background,
                        spec.namebox.borderWidth,
                        spec.namebox.borderStyle,
                        spec.namebox.borderColor,
                        spec.namebox.borderRadius,
                        spec.namebox.shadow,
                        spec.namebox.pattern,
                        scale,
                      ),
                    }}
                    className={`absolute z-30 leading-tight ${dragEnabled ? "cursor-move" : "cursor-pointer"}`}
                    title="드래그: 이름표 좌표 이동 · 클릭: 이름표(.namebox) 편집"
                  >
                    {sceneState?.speaker_name || "실비 (Sylvie)"}
                  </div>

                  {/* Quick Menu */}
                  <div
                    onClick={() => onSelectPart("quick", ".quick-menu")}
                    style={{ bottom: 4 * scale, fontSize: Math.max(8, spec.quickMenu.fontSize * scale) }}
                    className="absolute inset-x-0 flex items-center justify-center gap-1.5 z-30 cursor-pointer"
                    title="클릭: 빠른 메뉴(.quick-menu) 편집"
                  >
                    {["뒤로", "기록", "스킵", "자동", "저장", "Q.저장", "Q.로드", "설정"].map((lbl, idx) => (
                      <span
                        key={lbl}
                        style={{
                          padding: `${2 * scale}px ${6 * scale}px`,
                          borderRadius: spec.quickMenu.borderRadius * scale,
                          color: idx === 3 ? spec.quickMenu.selectedColor : spec.quickMenu.idleColor,
                          backgroundColor: spec.quickMenu.idleBg,
                        }}
                      >
                        {lbl}
                      </span>
                    ))}
                  </div>
                </>
              )}

              {/* Choice screen */}
              {screen === "choice" && (
                <div data-drag="choice" onPointerDown={beginDrag("choice")} className="absolute flex flex-col items-center z-20" style={{left:(spec.choice.x??W/2)*scale,top:(spec.choice.y??H/2)*scale,transform:"translate(-50%,-50%)",gap:spec.choice.spacing*scale}}>
                  {["옥상으로 올라가 바람을 쐰다", "도서관에서 오래된 기록을 찾아본다", "지금은 그냥 집으로 돌아간다"].map((label, idx) => {
                    const hovered = (hoverChoiceIdx ?? (focusChoice ? 0 : null)) === idx;
                    const surf = hovered ? spec.choice.hover : spec.choice.idle;
                    return (
                      <div
                        key={label}
                        onMouseEnter={() => setHoverChoiceIdx(idx)}
                        onMouseLeave={() => setHoverChoiceIdx(null)}
                        onClick={() => onSelectPart("choice", hovered ? ".choice-button:hover" : ".choice-button")}
                        style={{
                          width: spec.choice.width * scale,
                          padding: `${spec.choice.paddingY * scale}px ${spec.choice.paddingX * scale}px`,
                          color: surf.textColor,
                          fontSize: Math.max(9, spec.typography.textSize * scale),
                          textAlign: spec.choice.textAlign,
                          fontWeight: hovered ? 700 : 500,
                          textShadow: shadowCss(spec.typography.textShadow),
                          ...computeSurfaceStyle(
                            spec,
                            hovered ? "choice_hover" : "choice_idle",
                            surf.background,
                            surf.borderWidth,
                            surf.borderStyle,
                            surf.borderColor,
                            surf.borderRadius,
                            surf.shadow,
                            surf.pattern,
                            scale,
                          ),
                        }}
                        className="relative cursor-pointer"
                        title="선택지 편집"
                      >
                        {label}
                        {dragEnabled && idx === 0 && (
                          <span
                            data-drag="choice-width" onPointerDown={beginDrag("choice-width")} onClick={(e) => e.stopPropagation()}
                            title="좌/우 드래그: 선택지 폭 조절"
                            className="absolute -right-1 inset-y-1 w-2 cursor-ew-resize bg-cyan-400/80 rounded-sm"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Main Menu screen */}
              {screen === "main_menu" && (
                <>
                  <div
                    onClick={() => onSelectPart("menu", ".main-menu-overlay")}
                    style={{
                      background: `url("${mainOverlay}") 0 0 / 100% 100% no-repeat`,
                    }}
                    className="absolute inset-0 z-10 cursor-pointer"
                  />
                  <div
                    onClick={() => onSelectPart("menu", ".main-menu-overlay")}
                    data-drag="nav-x" onPointerDown={beginDrag("nav-x")}
                    style={{
                      left: spec.overlays.navigationXpos * scale,
                      gap: spec.overlays.navigationSpacing * scale,
                      fontSize: Math.max(10, spec.typography.interfaceSize * scale),
                    }}
                    className={`absolute top-[28%] flex flex-col z-20 ${dragEnabled ? "cursor-ew-resize" : ""}`}
                    title="좌/우 드래그: 내비게이션 X 위치 조절"
                  >
                    {["시작하기", "불러오기", "환경설정", "정보", "종료"].map((m, i) => (
                      <div
                        key={m}
                        style={{ color: i === 0 ? spec.palette.accent : spec.palette.mainMenuText, fontWeight: i === 0 ? 700 : 500 }}
                      >
                        {m}
                      </div>
                    ))}
                  </div>
                  <div className="absolute right-8 bottom-8 text-right z-20">
                    <div
                      style={{
                        color: spec.palette.mainMenuText,
                        fontSize: Math.max(16, spec.typography.titleSize * scale),
                        textShadow: shadowCss(spec.typography.textShadow),
                      }}
                      className="font-bold"
                    >
                      {projectIndex?.name ?? "Ren'Py Studio Game"}
                    </div>
                    <div style={{ color: spec.palette.idleSmall, fontSize: Math.max(9, 18 * scale) }}>v1.0</div>
                  </div>
                </>
              )}

              {/* Game Menu screen */}
              {screen === "game_menu" && (
                <>
                  <div
                    onClick={() => onSelectPart("menu", ".game-menu-overlay")}
                    style={{
                      background: getSlotVisualUrl(spec, "game_menu_overlay")
                        ? `url("${getSlotVisualUrl(spec, "game_menu_overlay")}") 0 0 / 100% 100% no-repeat`
                        : backgroundToCss(spec.overlays.gameMenu),
                    }}
                    className="absolute inset-0 z-10 cursor-pointer"
                  />
                  <div
                    onClick={() => onSelectPart("menu", ".game-menu-overlay")}
                    data-drag="nav-x" onPointerDown={beginDrag("nav-x")}
                    style={{
                      left: spec.overlays.navigationXpos * scale,
                      gap: spec.overlays.navigationSpacing * scale,
                      fontSize: Math.max(10, spec.typography.interfaceSize * scale),
                    }}
                    className={`absolute top-[16%] flex flex-col z-20 ${dragEnabled ? "cursor-ew-resize" : ""}`}
                  >
                    <div style={{ color: spec.palette.accent, fontWeight: 700, fontSize: Math.max(13, spec.typography.labelSize * scale) }}>
                      저장하기
                    </div>
                    {["불러오기", "기록", "환경설정", "메인 메뉴", "돌아가기"].map((m) => (
                      <div key={m} style={{ color: spec.palette.interfaceText }}>
                        {m}
                      </div>
                    ))}
                  </div>

                  {/* Save slots + Confirm Frame */}
                  <div className="absolute left-[28%] right-6 top-[16%] bottom-6 flex flex-col gap-3 z-20">
                    <div className="grid grid-cols-3 gap-2">
                      {[1, 2, 3].map((slot) => (
                        <div
                          key={slot}
                          style={{
                            padding: 10 * scale,
                            ...computeSurfaceStyle(
                              spec,
                              slot === 1 ? "slot_hover" : "slot_idle",
                              spec.frame.background,
                              spec.frame.borderWidth,
                              spec.frame.borderStyle,
                              slot === 1 ? spec.palette.accent : spec.palette.idle,
                              spec.frame.borderRadius,
                              spec.frame.shadow,
                              spec.frame.pattern,
                              scale,
                            ),
                          }}
                          className="aspect-[276/206] flex flex-col justify-between text-[9.5px]"
                        >
                          <div className="flex-1 rounded-sm bg-black/30 mb-1" />
                          <span style={{ color: spec.palette.interfaceText }}>슬롯 {slot}</span>
                        </div>
                      ))}
                    </div>
                    <div
                      onClick={() => onSelectPart("menu", ".frame")}
                      style={{
                        padding: spec.frame.padding * scale,
                        ...computeSurfaceStyle(
                          spec,
                          "frame",
                          spec.frame.background,
                          spec.frame.borderWidth,
                          spec.frame.borderStyle,
                          spec.frame.borderColor,
                          spec.frame.borderRadius,
                          spec.frame.shadow,
                          spec.frame.pattern,
                          scale,
                        ),
                      }}
                      className="flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <span style={{ color: spec.palette.interfaceText, fontSize: Math.max(9, spec.typography.interfaceSize * scale) }}>
                        프레임 / 확인 창 미리보기 (.frame)
                      </span>
                      <div className="w-36 h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: spec.palette.muted }}>
                        <div className="h-full w-2/3" style={{ backgroundColor: spec.palette.accent }} />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* Mockup tracing layer */}
              {mockupUrl && (
                <img
                  src={mockupUrl}
                  alt="mockup overlay"
                  draggable={false}
                  style={{ opacity: mockupOpacity }}
                  className="absolute inset-0 w-full h-full object-fill pointer-events-none z-40"
                />
              )}

              {/* Drag coordinate readout */}
              {dragInfo && (
                <div className="absolute top-2.5 right-2.5 z-40 ui-hud-pill px-2.5 py-1 font-mono text-[11px] tabular-nums text-[var(--ui-accent)]">
                  {dragInfo}
                </div>
              )}
            </div>
          </div>

          {/* Floating opaque bottom HUD row */}
          <div className="absolute inset-x-3 bottom-2.5 z-30 flex items-center justify-between gap-2 pointer-events-none">
            <span className="pointer-events-auto ui-hud-pill px-2.5 py-1 text-[11px] text-[var(--ui-text-muted)] truncate max-w-[70%]">
              {zoom > 1
                ? "빈 곳을 끌어 화면 이동"
                : dragEnabled
                  ? "드래그·방향키로 위치 조정 · Shift 10px · Esc 취소"
                  : "요소를 클릭해 속성 확인"}
            </span>

            <div className="pointer-events-auto ui-hud-pill p-0.5 gap-0.5 shrink-0">
              <button
                type="button"
                className="win98-btn-compact !min-h-[22px] !min-w-[24px] !px-1.5 text-[12px]"
                aria-label="축소"
                onClick={() => {
                  setZoom(Math.max(1, zoom - 0.25));
                  setPan({ x: 0, y: 0 });
                }}
              >
                −
              </button>
              <button
                type="button"
                className="win98-btn-compact !min-h-[22px] !px-2 text-[11px] font-mono tabular-nums"
                title="화면 맞춤"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                {zoom === 1 ? "맞춤" : `${Math.round(zoom * 100)}%`}
              </button>
              <button
                type="button"
                className="win98-btn-compact !min-h-[22px] !min-w-[24px] !px-1.5 text-[12px]"
                aria-label="확대"
                onClick={() => setZoom(Math.min(4, zoom + 0.25))}
              >
                +
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
