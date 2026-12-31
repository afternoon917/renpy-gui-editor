import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorStore } from "../store/editorStore";
import { useLayoutStore } from "../store/layoutStore";
import type { AssetPathReference } from "../lib/assetReferences";
import { alertNotice } from "../lib/confirmDialog";
import { findImageUsages } from "../lib/imageUsage";
import { playArrival } from "../lib/motion";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import {
  ALL_ASSET_DOCK_PANES,
  ASSET_PANE_META,
  type AssetDockPaneId,
} from "../lib/dockLayout";
import {
  useBench,
  openMedia,
  chooseDraft,
  nameDraft,
  deleteDraft,
  updateDraft,
  appliedLabel,
} from "../store/workbench";
import { GuiDesignerView } from "./GuiDesignerView";
import { GuiDialog } from "./GuiDialogs";
import { AssetEditor } from "./AssetEditor";
import { AssetBrowserGrid, RENPY_ASSET_MOVE_MIME } from "./AssetBrowserGrid";
import { AssetDockSlotHost, AssetDockSlotsProvider, useAssetDockSlots } from "./dock/AssetDockSlots";
import { GenericDockRenderer } from "./dock/DockRenderer";
import { type DockController, RENPY_ASSET_DOCK_PANE_MIME } from "./dock/PaneFrame";
import { MenuButton } from "./ui/MenuButton";
import { isTauri, assetUrl } from "../lib/api";
import { isImeComposing, isTextInputElement } from "../lib/a11y";
import {
  buildAssetFolderTree,
  filterAssetsInFolder,
  listFolderChoices,
  normalizeNewFolderPath,
  previewMoveImpact,
  type AssetTabKind,
  type FolderNode,
} from "../lib/assetFolders";
import { RENPY_ASSET_MIME } from "./AssetSidebar";
import { SilkIcon } from "./SilkIcon";
import "./workspace.css";

function useLayoutPreference<T>(key: string, initial: T) {
  const id = "studio:assets:" + key;
  const [value, set] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(id);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  return [
    value,
    (v: T) => {
      set(v);
      try {
        localStorage.setItem(id, JSON.stringify(v));
      } catch {
        /* optional */
      }
    },
  ] as const;
}

export function AssetWorkspace() {
  return (
    <AssetDockSlotsProvider>
      <AssetWorkspaceInner />
    </AssetDockSlotsProvider>
  );
}

function MoveReferenceList({ refs }: { refs: AssetPathReference[] }) {
  return (
    <ul className="max-h-[110px] overflow-auto font-mono text-[10px]">
      {refs.map((r, i) => (
        <li key={`${r.file}:${r.line}:${i}`} className="truncate" title={r.text}>
          {r.file}:{r.line} <span className="ui-muted">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

let lastConsumedAssetWorkspaceArrivalToken = 0;

function AssetWorkspaceInner() {
  const {
    projectIndex: p,
    importProjectAssets,
    createAssetFolder,
    moveAssetFile,
    previewAssetMoveReferences,
    loadProjectGuiDesign,
    runtimeCaps,
    sidebarArrival,
    setStatus,
  } = useEditorStore();
  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const activeAssetPane = useUiOverlayStore((s) => s.activeAssetPane);
  const setActiveAssetPane = useUiOverlayStore((s) => s.setActiveAssetPane);
  const draggingAssetDockPane = useUiOverlayStore((s) => s.draggingAssetDockPane);
  const setDraggingAssetDockPane = useUiOverlayStore((s) => s.setDraggingAssetDockPane);

  const assetDockTree = useLayoutStore((s) => s.assetDockTree);
  const assetMaximizedPane = useLayoutStore((s) => s.assetMaximizedPane);
  const assetActivePresetId = useLayoutStore((s) => s.assetActivePresetId);
  const lastMovedAssetPane = useLayoutStore((s) => s.lastMovedAssetPane);
  const uiScale = useLayoutStore((s) => s.uiScale);
  const moveAssetDockPane = useLayoutStore((s) => s.moveAssetDockPane);
  const detachAssetDockTab = useLayoutStore((s) => s.detachAssetDockTab);
  const closeAssetPane = useLayoutStore((s) => s.closeAssetPane);
  const resizeAssetDockSplit = useLayoutStore((s) => s.resizeAssetDockSplit);
  const equalizeAssetDockSplit = useLayoutStore((s) => s.equalizeAssetDockSplit);
  const setActiveAssetDockTab = useLayoutStore((s) => s.setActiveAssetDockTab);
  const toggleMaximizeAssetPane = useLayoutStore((s) => s.toggleMaximizeAssetPane);

  const slots = useAssetDockSlots();
  const w = useBench();

  const [activeTab, setActiveTab] = useLayoutPreference<AssetTabKind>("tab", "gui");
  const [imgViewMode, setImgViewMode] = useLayoutPreference<"list" | "grid">("imgView", "list");
  const [includeSubs, setIncludeSubs] = useLayoutPreference<boolean>("includeSubs", true);

  const assetController = useMemo<DockController<AssetDockPaneId>>(
    () => ({
      tree: assetDockTree,
      maximizedPane: assetMaximizedPane,
      activePane: activeAssetPane,
      draggingPane: draggingAssetDockPane,
      allPanes: ALL_ASSET_DOCK_PANES,
      meta: ASSET_PANE_META,
      mimeType: RENPY_ASSET_DOCK_PANE_MIME,
      activePresetId: assetActivePresetId,
      uiScale,
      lastMovedPane: lastMovedAssetPane,
      movePane: moveAssetDockPane,
      detachTab: detachAssetDockTab,
      closePane: closeAssetPane,
      resizeSplit: resizeAssetDockSplit,
      equalizeSplit: equalizeAssetDockSplit,
      setActiveTab: setActiveAssetDockTab,
      toggleMaximize: toggleMaximizeAssetPane,
      setActivePane: setActiveAssetPane,
      setDraggingPane: setDraggingAssetDockPane,
    }),
    [
      assetDockTree,
      assetMaximizedPane,
      assetActivePresetId,
      lastMovedAssetPane,
      uiScale,
      activeAssetPane,
      draggingAssetDockPane,
      moveAssetDockPane,
      detachAssetDockTab,
      closeAssetPane,
      resizeAssetDockSplit,
      equalizeAssetDockSplit,
      setActiveAssetDockTab,
      toggleMaximizeAssetPane,
      setActiveAssetPane,
      setDraggingAssetDockPane,
    ],
  );

  const [selectedFolders, setSelectedFolders] = useState<Record<"image" | "audio", string | null>>({
    image: "images",
    audio: null,
  });
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({
    images: true,
    audio: true,
    gui: false,
  });
  const [browserOpen, setBrowserOpen] = useState(false);
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const [q, search] = useState("");
  const [link, relink] = useState(false);

  // Dialogs
  const [folderDialog, setFolderDialog] = useState<{
    kind: "image" | "audio";
    parent: string;
    name: string;
    error: string;
  } | null>(null);
  const [moveDialog, setMoveDialog] = useState<{
    kind: "image" | "audio";
    fromRel: string;
    targetFolder: string;
    newSub: string;
    error: string;
    /** 파일 경로 문자열로 쓰는 줄. 이동하면서 함께 고칠 수 있다. */
    pathRefs: AssetPathReference[];
    /** scene/show/hide에서 이미지 이름으로 쓰는 줄 */
    nameRefs: AssetPathReference[];
    /** 읽지 못해 참조를 확인하지 못한 스크립트 */
    unread: string[];
    updateRefs: boolean;
  } | null>(null);
  const moving = useRef(false);

  const input = useRef<HTMLInputElement>(null);
  const [tools, host] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sidebarArrival || sidebarArrival.token <= lastConsumedAssetWorkspaceArrivalToken) return;
    if (sidebarArrival.kind === "file" || Date.now() - sidebarArrival.at > 3000) {
      lastConsumedAssetWorkspaceArrivalToken = sidebarArrival.token;
      return;
    }
    const tone = sidebarArrival.kind === "image" ? "outline" : "default";
    let count = 0;
    let firstEl: HTMLElement | null = null;
    for (const k of sidebarArrival.keys) {
      if (count >= 24) break;
      const fullKey = `${sidebarArrival.kind}:${k}`;
      const el = document.querySelector<HTMLElement>(`.aw [data-arrival-key="${CSS.escape(fullKey)}"]`);
      if (el) {
        if (!firstEl) firstEl = el;
        playArrival(el, tone);
        count += 1;
      }
    }
    if (count > 0) {
      lastConsumedAssetWorkspaceArrivalToken = sidebarArrival.token;
      if (sidebarArrival.kind === "folder" && firstEl) {
        firstEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [sidebarArrival, p, activeTab, expandedDirs]);

  useEffect(() => {
    setSelectedFolders({ image: "images", audio: null });
    setFolderDialog(null);
    setMoveDialog(null);
    setBrowserOpen(false);
    setDropFolder(null);
    relink(false);
  }, [p?.root_path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e) || e.defaultPrevented || isTextInputElement(e.target)) return;
      if (e.key === "Escape" && browserOpen && !folderDialog && !moveDialog && !w.rename && !link) {
        setBrowserOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [browserOpen, folderDialog, moveDialog, w.rename, link]);

  const current = w.current;
  const data = current?.data;
  const gui = data?.kind === "gui";
  const designs = w.docs.filter((d) => d.data.kind === "gui");
  const matches = (s: string) => s.toLowerCase().includes(q.toLowerCase().trim());

  const imageTree = useMemo(
    () =>
      buildAssetFolderTree(
        "image",
        (p?.images ?? []).map((i) => i.rel_path),
        p?.asset_folders ?? [],
      ),
    [p?.images, p?.asset_folders],
  );
  const audioTree = useMemo(
    () =>
      buildAssetFolderTree(
        "audio",
        (p?.audio ?? []).map((a) => a.rel_path),
        p?.asset_folders ?? [],
      ),
    [p?.audio, p?.asset_folders],
  );

  const mediaKind: "image" | "audio" = activeTab === "audio" ? "audio" : "image";
  const activeTree = mediaKind === "image" ? imageTree : audioTree;
  const activeFolder = selectedFolders[mediaKind];

  const filteredImages = useMemo(
    () => filterAssetsInFolder(p?.images ?? [], selectedFolders.image, includeSubs, q),
    [p?.images, selectedFolders.image, includeSubs, q],
  );
  const filteredAudio = useMemo(
    () => filterAssetsInFolder(p?.audio ?? [], selectedFolders.audio, includeSubs, q),
    [p?.audio, selectedFolders.audio, includeSubs, q],
  );
  const activeItems = mediaKind === "image" ? filteredImages : filteredAudio;

  const draftPaths = useMemo(() => {
    const s = new Set<string>();
    for (const d of w.docs) {
      if (d.data.kind === mediaKind) s.add(d.data.path);
    }
    return s;
  }, [w.docs, mediaKind]);

  const message = w.error && (
    <div role="alert" className="aw-error">
      {w.error}
      {w.ready ? (
        <button onClick={() => useBench.setState({ error: "" })}>닫기</button>
      ) : (
        <button onClick={() => void loadProjectGuiDesign()}>다시 시도</button>
      )}
    </div>
  );

  if (!p || !current || !data || !w.ready || p.root_path !== w.root)
    return (
      <div className="m-auto">{message || (!p ? "프로젝트를 먼저 여세요." : "작업본을 불러오는 중…")}</div>
    );

  const files = (kind: "image" | "audio") => (kind === "image" ? p.images : p.audio);
  const source = gui ? undefined : files(data.kind).find((f) => f.rel_path === data.path);
  const mode = (rename: "new" | "rename" | "duplicate") => {
    useBench.setState({ rename, error: "" });
  };
  const mediaSource =
    !gui && source ? { kind: data.kind, abs_path: source.abs_path, rel_path: source.rel_path } : null;

  const folderImportDefault = (kind: "image" | "audio", folderOverride?: string) => {
    const target = folderOverride ?? selectedFolders[kind];
    if (target !== null) return target;
    return kind === "image" ? "images" : "audio";
  };

  const triggerImport = (kind: "image" | "audio", folderOverride?: string) => {
    const subdir = folderImportDefault(kind, folderOverride);
    if (isTauri() && runtimeCaps.can_pick_directory) {
      void importProjectAssets(kind, subdir);
      return;
    }
    const el = input.current;
    if (!el) return;
    el.dataset.kind = kind;
    el.dataset.subdir = subdir;
    el.accept = kind + "/*";
    el.click();
  };

  const openNewFolderDialog = (kind: "image" | "audio", parentOverride?: string) => {
    const rawParent = parentOverride ?? selectedFolders[kind] ?? (kind === "image" ? "images" : "audio");
    const parent = rawParent === "" ? (kind === "image" ? "images" : "audio") : rawParent;
    setFolderDialog({ kind, parent, name: "", error: "" });
  };

  const submitNewFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderDialog) return;
    const res = normalizeNewFolderPath(folderDialog.kind, folderDialog.parent, folderDialog.name);
    if (!res.ok) {
      setFolderDialog({ ...folderDialog, error: res.error });
      return;
    }
    const created = await createAssetFolder(res.path);
    if (!created) {
      setFolderDialog({ ...folderDialog, error: "폴더를 생성하지 못했습니다" });
      return;
    }
    const parts = created.split("/");
    const nextExp: Record<string, boolean> = {};
    let cur = "";
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      nextExp[cur] = true;
    }
    setExpandedDirs((prev) => ({ ...prev, ...nextExp }));
    setSelectedFolders((prev) => ({ ...prev, [folderDialog.kind]: created }));
    setActiveTab(folderDialog.kind);
    setFolderDialog(null);
  };

  const moveReferences = async (kind: "image" | "audio", fromRel: string) => {
    const { refs: pathRefs, unread, sources } = await previewAssetMoveReferences(fromRel);
    const seen = new Set(pathRefs.map((r) => `${r.file}:${r.line}`));
    // image 문으로 정의한 이름은 경로 참조만 고치면 그대로 쓸 수 있다.
    const named = kind === "image" ? p.images.filter((i) => i.rel_path === fromRel && !i.explicit_def) : [];
    const nameRefs = named
      .flatMap((img) => findImageUsages(sources, img, p.images))
      .filter((r) => !seen.has(`${r.file}:${r.line}`));
    return { pathRefs, nameRefs, unread };
  };

  /** 이동하면 이미지 이름으로 쓴 줄이 이 파일을 찾지 못하게 되는지 */
  const breaksImageName = (kind: "image" | "audio", fromRel: string, impact: { nextRel: string; specChanged: boolean }) =>
    kind === "image" &&
    (impact.specChanged || (/^images\//i.test(fromRel) && !/^images\//i.test(impact.nextRel)));

  const openMoveDialog = async (kind: "image" | "audio", fromRel: string, targetFolder?: string) => {
    const root = p.root_path;
    const refs = await moveReferences(kind, fromRel);
    if (useEditorStore.getState().projectIndex?.root_path !== root) return;
    const curDir = fromRel.includes("/") ? fromRel.slice(0, fromRel.lastIndexOf("/")) : "";
    const choices = listFolderChoices(
      kind,
      files(kind).map((f) => f.rel_path),
      p.asset_folders ?? [],
    );
    const fallback = choices.find((c) => c !== curDir) ?? (kind === "image" ? "images" : "audio");
    setMoveDialog({
      kind,
      fromRel,
      targetFolder: targetFolder ?? fallback,
      newSub: "",
      error: "",
      ...refs,
      updateRefs: true,
    });
  };

  const submitMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveDialog || moving.current) return;
    let dest = moveDialog.targetFolder;
    if (moveDialog.newSub.trim()) {
      const normalized = normalizeNewFolderPath(moveDialog.kind, dest, moveDialog.newSub);
      if (!normalized.ok) {
        setMoveDialog({ ...moveDialog, error: normalized.error });
        return;
      }
      dest = normalized.path;
    }
    moving.current = true;
    const moved = await moveAssetFile(moveDialog.kind, moveDialog.fromRel, dest, {
      updateReferences: moveDialog.updateRefs && moveDialog.pathRefs.length > 0,
    }).finally(() => {
      moving.current = false;
    });
    if (!moved) {
      setMoveDialog({ ...moveDialog, error: "파일을 이동하지 못했습니다" });
      return;
    }
    setMoveDialog(null);
  };

  const handleDropMove = async (kind: "image" | "audio", fromRel: string, targetFolder: string) => {
    const impact = previewMoveImpact(kind, fromRel, targetFolder);
    if (impact.nextRel !== fromRel) {
      const root = p.root_path;
      const { pathRefs, nameRefs, unread } = await moveReferences(kind, fromRel);
      if (useEditorStore.getState().projectIndex?.root_path !== root) return;
      if (impact.specChanged || pathRefs.length > 0 || unread.length > 0 || (nameRefs.length > 0 && breaksImageName(kind, fromRel, impact))) {
        await openMoveDialog(kind, fromRel, targetFolder);
        return;
      }
    }
    void moveAssetFile(kind, fromRel, targetFolder);
  };

  /** 원본이 사라진 작업본 삭제. 삭제 확인은 현재 작업본에만 있으므로 먼저 연다. */
  const deleteOrphanDraft = async (d: (typeof w.docs)[number]) => {
    setBrowserOpen(false);
    await chooseDraft(d);
    if (useBench.getState().current?.id === d.id) await deleteDraft();
  };

  const handleOpenMedia = (kind: "image" | "audio", relPath: string) => {
    setBrowserOpen(false);
    void openMedia(kind, relPath);
  };

  const handleAssetContextMenu = (
    e: React.MouseEvent,
    kind: "image" | "audio",
    relPath: string,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    openContextMenu({
      x: e.clientX,
      y: e.clientY,
      label: `${relPath.split("/").pop()} 메뉴`,
      items: [
        {
          id: "aw-open",
          label: "보정 편집기 열기",
          icon: kind === "image" ? "picture" : "sound",
          onSelect: () => handleOpenMedia(kind, relPath),
        },
        {
          id: "aw-move",
          label: "폴더 이동…",
          icon: "folder_go",
          onSelect: () => openMoveDialog(kind, relPath),
        },
        {
          id: "aw-copy",
          label: "상대 경로 복사",
          icon: "page_copy",
          onSelect: () => {
            void navigator.clipboard?.writeText(relPath).catch(() => {});
            setStatus(`경로 복사됨: ${relPath}`);
          },
        },
      ],
    });
  };

  const makeFolderDropHandlers = (folderPath: string) => ({
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!e.dataTransfer.types.includes(RENPY_ASSET_MOVE_MIME)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropFolder !== folderPath) setDropFolder(folderPath);
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
        setDropFolder((cur) => (cur === folderPath ? null : cur));
      }
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      const raw = e.dataTransfer.getData(RENPY_ASSET_MOVE_MIME);
      setDropFolder(null);
      if (!raw) return;
      e.preventDefault();
      try {
        const parsed = JSON.parse(raw) as { kind: "image" | "audio"; relPath: string };
        if (parsed.kind === mediaKind && parsed.relPath) {
          handleDropMove(mediaKind, parsed.relPath, folderPath);
        }
      } catch {
        /* ignore malformed payload */
      }
    },
  });

  const renderFolderNodes = (nodes: FolderNode[]) =>
    nodes.map((node) => {
      const isExpanded = expandedDirs[node.path] ?? node.depth === 0;
      const isSelected = activeFolder === node.path;
      const hasKids = node.children.length > 0;
      return (
        <div key={node.path || "__root__"}>
          <div
            data-arrival-key={`folder:${node.path}`}
            className={`aw-folder-row ${isSelected ? "is-selected" : ""} ${dropFolder === node.path ? "is-drop-target" : ""}`}
            style={{ paddingLeft: `${6 + node.depth * 14}px` }}
            {...makeFolderDropHandlers(node.path)}
          >
            {hasKids ? (
              <button
                type="button"
                className="aw-folder-twist"
                aria-label={isExpanded ? `${node.name} 접기` : `${node.name} 펼치기`}
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedDirs((prev) => ({ ...prev, [node.path]: !isExpanded }));
                }}
              >
                {isExpanded ? "▾" : "▸"}
              </button>
            ) : (
              <span className="aw-folder-twist" aria-hidden="true" />
            )}
            <button
              type="button"
              className="aw-folder-btn"
              onClick={() => setSelectedFolders((prev) => ({ ...prev, [mediaKind]: node.path }))}
              title={node.path || "game/"}
            >
              <SilkIcon name="folder" size={13} />
              <span className="truncate flex-1">{node.name}</span>
              <span className="text-[10px] ui-muted tabular-nums shrink-0">{node.totalCount}</span>
            </button>
          </div>
          {hasKids && isExpanded && renderFolderNodes(node.children)}
        </div>
      );
    });

  const movePreview = moveDialog
    ? previewMoveImpact(
        moveDialog.kind,
        moveDialog.fromRel,
        moveDialog.newSub.trim()
          ? normalizeNewFolderPath(moveDialog.kind, moveDialog.targetFolder, moveDialog.newSub).ok
            ? (normalizeNewFolderPath(moveDialog.kind, moveDialog.targetFolder, moveDialog.newSub) as { ok: true; path: string }).path
            : moveDialog.targetFolder
          : moveDialog.targetFolder,
      )
    : null;

  const folderPreview = folderDialog
    ? normalizeNewFolderPath(folderDialog.kind, folderDialog.parent, folderDialog.name)
    : null;

  const activeFolderLabel =
    activeFolder === null
      ? "전체"
      : activeFolder === ""
        ? "game/ 루트"
        : activeFolder;

  return (
    <div className="aw">
      {w.rename && (
        <GuiDialog
          title={w.rename === "new" ? "새 시안" : w.rename === "rename" ? "이름 변경" : "다른 이름으로 저장"}
          busy={w.busy}
          close={() => useBench.setState({ rename: null, error: "" })}
        >
          <form
            className="p-4 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void nameDraft(String(new FormData(e.currentTarget).get("name")));
            }}
          >
            <input
              name="name"
              aria-label="시안 이름"
              required
              pattern=".*\S.*"
              maxLength={80}
              autoFocus
              placeholder="시안 이름"
              className="flex-1 min-w-0 h-[28px] px-2"
              defaultValue={
                w.rename === "new" ? "" : current.name + (w.rename === "duplicate" ? " 사본" : "")
              }
            />
            <button disabled={w.busy} className="win98-btn-compact win98-btn-primary">
              저장
            </button>
          </form>
          {message}
        </GuiDialog>
      )}

      {folderDialog && (
        <GuiDialog
          title={folderDialog.kind === "image" ? "새 이미지 폴더" : "새 오디오 폴더"}
          close={() => setFolderDialog(null)}
        >
          <form className="p-4 space-y-3 min-w-[320px] max-w-[92vw]" onSubmit={(e) => void submitNewFolder(e)}>
            <label className="block space-y-1 text-[11px]">
              <span className="font-semibold">상위 폴더</span>
              <select
                value={folderDialog.parent}
                onChange={(e) => setFolderDialog({ ...folderDialog, parent: e.target.value, error: "" })}
                className="w-full h-[28px] px-2 font-mono text-[11px]"
              >
                {listFolderChoices(
                  folderDialog.kind,
                  files(folderDialog.kind).map((f) => f.rel_path),
                  p.asset_folders ?? [],
                )
                  .filter((c) => c !== "")
                  .map((dir) => (
                    <option key={dir} value={dir}>
                      game/{dir}/
                    </option>
                  ))}
              </select>
            </label>

            <label className="block space-y-1 text-[11px]">
              <span className="font-semibold">폴더 이름</span>
              <input
                type="text"
                autoFocus
                placeholder={folderDialog.kind === "image" ? "예: bg 또는 chars/sylvie" : "예: bgm 또는 sfx"}
                value={folderDialog.name}
                onChange={(e) => setFolderDialog({ ...folderDialog, name: e.target.value, error: "" })}
                className="w-full h-[28px] px-2 font-mono text-[11.5px]"
              />
            </label>

            <div className="text-[10.5px] ui-muted bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] px-2.5 py-1.5 font-mono">
              {folderPreview?.ok
                ? `생성 경로: game/${folderPreview.path}/`
                : `상위 경로: game/${folderDialog.parent}/`}
            </div>

            {folderDialog.error && (
              <div role="alert" className="text-[11px] text-[var(--ui-danger)] font-medium">
                {folderDialog.error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="win98-btn-compact" onClick={() => setFolderDialog(null)}>
                취소
              </button>
              <button type="submit" className="win98-btn-compact win98-btn-primary">
                만들기
              </button>
            </div>
          </form>
        </GuiDialog>
      )}

      {moveDialog && (
        <GuiDialog title="에셋 폴더 이동" close={() => setMoveDialog(null)}>
          <form className="p-4 space-y-3 min-w-[340px] max-w-[92vw]" onSubmit={(e) => void submitMove(e)}>
            <div className="text-[11px] space-y-1">
              <span className="ui-muted">이동할 파일</span>
              <div className="font-mono font-semibold bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] px-2.5 py-1.5 break-all">
                game/{moveDialog.fromRel}
              </div>
            </div>

            <label className="block space-y-1 text-[11px]">
              <span className="font-semibold">대상 폴더</span>
              <select
                value={moveDialog.targetFolder}
                onChange={(e) => setMoveDialog({ ...moveDialog, targetFolder: e.target.value, error: "" })}
                className="w-full h-[28px] px-2 font-mono text-[11px]"
              >
                {listFolderChoices(
                  moveDialog.kind,
                  files(moveDialog.kind).map((f) => f.rel_path),
                  p.asset_folders ?? [],
                ).map((dir) => (
                  <option key={dir || "__root__"} value={dir}>
                    {dir ? `game/${dir}/` : "game/ 루트"}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-[11px]">
              <span className="font-semibold">새 하위 폴더 이름 (선택)</span>
              <input
                type="text"
                placeholder="비워 두면 선택한 폴더로 바로 이동"
                value={moveDialog.newSub}
                onChange={(e) => setMoveDialog({ ...moveDialog, newSub: e.target.value, error: "" })}
                className="w-full h-[28px] px-2 font-mono text-[11px]"
              />
            </label>

            {movePreview && (
              <div className="text-[10.5px] space-y-1 bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] px-2.5 py-2">
                <div className="font-mono">
                  <span className="ui-muted">이동 후: </span>
                  <span className="font-semibold">game/{movePreview.nextRel}</span>
                </div>
                {movePreview.specChanged && (
                  <div className="text-[var(--ui-status-warn-fg)] bg-[var(--ui-status-warn-bg)] border border-[var(--ui-status-warn-border)] rounded-[var(--ui-radius-sm)] px-2 py-1">
                    Ren&apos;Py 태그 변경: <code>{movePreview.oldSpec}</code> → <code>{movePreview.newSpec}</code>
                  </div>
                )}
                {movePreview.nextRel !== moveDialog.fromRel && moveDialog.pathRefs.length > 0 && (
                  <>
                    <div>이 경로를 쓰는 스크립트 {moveDialog.pathRefs.length}곳</div>
                    <MoveReferenceList refs={moveDialog.pathRefs} />
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="!w-auto !min-w-0 !flex-none"
                        checked={moveDialog.updateRefs}
                        onChange={(e) => setMoveDialog({ ...moveDialog, updateRefs: e.target.checked })}
                      />
                      <span className="font-semibold">참조도 함께 수정</span>
                    </label>
                  </>
                )}
                {movePreview.nextRel !== moveDialog.fromRel && moveDialog.unread.length > 0 && (
                  <div className="text-[var(--ui-status-warn-fg)]">
                    읽지 못해 참조를 확인하지 못한 파일: {moveDialog.unread.join(", ")}
                  </div>
                )}
                {moveDialog.nameRefs.length > 0 &&
                  breaksImageName(moveDialog.kind, moveDialog.fromRel, movePreview) && (
                    <>
                      <div className="text-[var(--ui-status-warn-fg)]">
                        이미지 이름을 더는 찾지 못할 수 있어 직접 고쳐야 하는 줄 {moveDialog.nameRefs.length}곳
                      </div>
                      <MoveReferenceList refs={moveDialog.nameRefs} />
                    </>
                  )}
              </div>
            )}

            {moveDialog.error && (
              <div role="alert" className="text-[11px] text-[var(--ui-danger)] font-medium">
                {moveDialog.error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="win98-btn-compact" onClick={() => setMoveDialog(null)}>
                취소
              </button>
              <button type="submit" className="win98-btn-compact win98-btn-primary">
                이동
              </button>
            </div>
          </form>
        </GuiDialog>
      )}

      {link && !gui && (
        <GuiDialog title="원본 다시 연결" close={() => relink(false)}>
          <div className="overflow-auto p-3">
            {files(data.kind).map((f) => (
              <button
                key={f.rel_path}
                className="block p-2 ui-row-hover"
                onClick={() => {
                  if (data.path === f.rel_path) {
                    relink(false);
                    return;
                  }
                  if (
                    w.docs.some(
                      (x) => x.id !== current.id && x.data.kind === data.kind && x.data.path === f.rel_path,
                    )
                  ) {
                    void alertNotice({
                      title: "원본 연결 불가",
                      message: "이미 편집 설정이 있는 파일입니다.",
                    });
                    return;
                  }
                  updateDraft({ ...data, path: f.rel_path, fingerprint: undefined });
                  relink(false);
                }}
              >
                {f.rel_path}
              </button>
            ))}
          </div>
        </GuiDialog>
      )}

      {!w.rename && message}

      <div className="aw-bar">
        <MenuButton
          label={gui ? current.name : "시안 열기"}
          ariaLabel="시안 관리"
          items={[
            { id: "new", label: "새 시안…", onSelect: () => mode("new") },
            ...(gui
              ? [
                  {
                    id: "duplicate",
                    label: "다른 이름으로 저장…",
                    shortcut: "Ctrl+Shift+S",
                    onSelect: () => mode("duplicate"),
                  },
                  { id: "rename", label: "이름 변경…", onSelect: () => mode("rename") },
                  {
                    id: "delete",
                    label: "시안 삭제…",
                    disabled: designs.length < 2,
                    onSelect: () => void deleteDraft(),
                  },
                ]
              : []),
            { type: "separator" },
            ...designs.map((d) => ({
              id: d.id,
              label: d.name,
              checked: d.id === current.id,
              onSelect: () => {
                setBrowserOpen(false);
                void chooseDraft(d);
              },
            })),
          ]}
        />
        {!gui && (
          <strong className="truncate max-w-[24vw] font-mono text-[11px]" title={data.path}>
            {data.path}
          </strong>
        )}
        <span
          role="status"
          title={
            gui
              ? `${w.busy ? "저장 중" : w.dirty ? "수정 중" : w.savedAt ? "저장됨" : "기본 시안"} · ${appliedLabel(w)}${!isTauri() ? " · 브라우저" : ""}`
              : "원본 보호"
          }
          className={`ui-status-pill ${w.busy || w.dirty ? "is-warn" : w.savedAt ? "is-ok" : "is-neutral"}`}
        >
          {w.busy ? "저장 중…" : w.dirty ? "수정 중" : w.savedAt ? "저장됨" : gui ? (appliedLabel(w).includes("적용됨") ? "적용됨" : "미적용") : "원본 보호"}
        </span>
        {!gui && (
          <button className="win98-btn-compact" onClick={() => relink(true)}>
            원본 다시 연결
          </button>
        )}
        {!gui && !source && (
          <button className="win98-btn-compact" disabled={w.busy} onClick={() => void deleteDraft()}>
            작업본 삭제
          </button>
        )}
        <div ref={host} className="flex ml-auto items-center gap-1.5" style={{ display: browserOpen ? "none" : undefined }} />
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <GenericDockRenderer<AssetDockPaneId>
          controller={assetController}
          ariaLabel="에셋 작업 공간"
          renderBody={(paneId) => <AssetDockSlotHost paneId={paneId} />}
          renderHeaderExtra={(paneId) => {
            if (paneId === "asset_list") {
              return (
                <span className="font-mono text-[9.5px] opacity-80 shrink-0 tabular-nums">
                  {activeTab === "gui" ? designs.length : activeItems.length}개
                </span>
              );
            }
            if (paneId === "asset_stage") {
              const label = browserOpen && activeTab !== "gui" ? "전체 보기" : gui ? current.name : data.path;
              return <span className="font-mono text-[9.5px] opacity-80 truncate">{label}</span>;
            }
            if (paneId === "asset_inspector") {
              const label = gui
                ? w.editing
                  ? "편집 중"
                  : "읽기 전용"
                : data.kind === "image"
                  ? "이미지 보정"
                  : "오디오 보정";
              return <span className="text-[9.5px] opacity-80 shrink-0">{label}</span>;
            }
            if (paneId === "asset_code" && gui) {
              return <span className="font-mono text-[9.5px] opacity-80 shrink-0">CSS · Ren&apos;Py</span>;
            }
            return null;
          }}
        />
      </div>

      {slots.asset_list &&
        createPortal(
          <div className="aw-list">
              {/* Segmented category tabs */}
              <div className="aw-tabs-wrap">
                <div role="tablist" aria-label="에셋 분류" className="ui-segmented w-full">
                  {(
                    [
                      ["gui", "GUI", designs.length],
                      ["image", "이미지", p.images.length],
                      ["audio", "오디오", p.audio.length],
                    ] as const
                  ).map(([id, label, count]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === id}
                      className="flex-1 !min-h-[24px] !px-1.5 text-[11px]"
                      onClick={() => {
                        setActiveTab(id);
                        if (id === "gui") setBrowserOpen(false);
                      }}
                    >
                      <span>{label}</span>
                      <span className="opacity-70 tabular-nums text-[10px]">{count}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Search + Quick Import / New Folder / Expand */}
              <div className="aw-list-search flex items-center gap-1 p-2">
                <input
                  type="search"
                  aria-label="에셋 검색"
                  placeholder={activeTab === "gui" ? "시안 검색…" : "파일·폴더 검색…"}
                  value={q}
                  onChange={(e) => search(e.target.value)}
                  className="min-w-0 flex-1"
                />
                {activeTab !== "gui" && (
                  <button
                    type="button"
                    aria-pressed={browserOpen}
                    title={browserOpen ? "편집기로 돌아가기" : "중앙 그리드로 넓게 보기"}
                    aria-label="에셋 브라우저 넓게 보기"
                    className={`win98-btn-compact !min-h-[26px] !px-1.5 shrink-0 text-[10.5px] ${browserOpen ? "is-active" : ""}`}
                    onClick={() => setBrowserOpen(!browserOpen)}
                  >
                    <SilkIcon name="images" size={12} />
                    <span>{browserOpen ? "닫기" : "넓게"}</span>
                  </button>
                )}
                <MenuButton
                  label="+"
                  ariaLabel="에셋 추가"
                  items={
                    activeTab === "gui"
                      ? [
                          { id: "design", label: "새 시안…", onSelect: () => mode("new") },
                          { id: "image", label: "이미지 가져오기…", onSelect: () => triggerImport("image", "images") },
                          { id: "audio", label: "오디오 가져오기…", onSelect: () => triggerImport("audio", "audio") },
                        ]
                      : [
                          {
                            id: "import-cur",
                            label: `현재 폴더에 가져오기… (${folderImportDefault(mediaKind) || "game/"})`,
                            icon: "add",
                            onSelect: () => triggerImport(mediaKind),
                          },
                          {
                            id: "new-folder",
                            label: "새 폴더 만들기…",
                            icon: "folder",
                            onSelect: () => openNewFolderDialog(mediaKind),
                          },
                          { type: "separator" },
                          { id: "design", label: "새 GUI 시안…", onSelect: () => mode("new") },
                        ]
                  }
                />
                <input
                  hidden
                  type="file"
                  ref={input}
                  multiple
                  onChange={(e) => {
                    const kind = e.target.dataset.kind === "image" ? "image" : "audio";
                    const subdir = e.target.dataset.subdir ?? (kind === "image" ? "images" : "audio");
                    const items = Array.from(e.target.files ?? []);
                    if (items.length) void importProjectAssets(kind, subdir, items);
                    e.target.value = "";
                  }}
                />
              </div>

              {activeTab === "gui" ? (
                <div className="flex-1 min-h-0 overflow-auto">
                  <div className="aw-section-bar">
                    <span>GUI 시안 · {designs.length}</span>
                    <button
                      type="button"
                      className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
                      onClick={() => mode("new")}
                    >
                      + 새 시안
                    </button>
                  </div>
                  {designs
                    .filter((d) => matches(d.name))
                    .map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className="aw-item-row"
                        aria-pressed={current.id === d.id}
                        onClick={() => {
                          setBrowserOpen(false);
                          void chooseDraft(d);
                        }}
                      >
                        <span
                          className="aw-swatch"
                          style={{
                            background: d.data.kind === "gui" ? d.data.spec.palette.accent : undefined,
                          }}
                        />
                        <span className="truncate">{d.name}</span>
                      </button>
                    ))}
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  {/* Folder Tree Section */}
                  <div className="aw-folder-pane">
                    <div className="aw-section-bar">
                      <span>폴더</span>
                      <button
                        type="button"
                        className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
                        onClick={() => openNewFolderDialog(mediaKind)}
                        title="새 폴더 만들기"
                      >
                        + 폴더
                      </button>
                    </div>
                    <div className="aw-folder-tree">
                      <div
                        className={`aw-folder-row ${activeFolder === null ? "is-selected" : ""}`}
                        style={{ paddingLeft: "6px" }}
                      >
                        <span className="aw-folder-twist" aria-hidden="true" />
                        <button
                          type="button"
                          className="aw-folder-btn"
                          onClick={() => setSelectedFolders((prev) => ({ ...prev, [mediaKind]: null }))}
                        >
                          <SilkIcon name={mediaKind === "image" ? "images" : "music"} size={13} />
                          <span className="truncate flex-1">전체</span>
                          <span className="text-[10px] ui-muted tabular-nums shrink-0">
                            {files(mediaKind).length}
                          </span>
                        </button>
                      </div>
                      {renderFolderNodes(activeTree)}
                    </div>
                  </div>

                  {/* Asset Items Section */}
                  <div className="aw-items-pane">
                    <div className="aw-section-bar">
                      <span className="truncate font-mono text-[10.5px]" title={activeFolderLabel}>
                        {activeFolderLabel} · {activeItems.length}
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {mediaKind === "image" && (
                          <button
                            type="button"
                            className="win98-btn-compact !min-h-[20px] !px-1.5 text-[10px]"
                            onClick={() => setImgViewMode(imgViewMode === "list" ? "grid" : "list")}
                            title={imgViewMode === "list" ? "2열 썸네일로 보기" : "목록으로 보기"}
                          >
                            {imgViewMode === "list" ? "2열" : "목록"}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      {/* Orphaned media drafts */}
                      {w.docs
                        .filter(
                          (d) =>
                            d.data.kind === mediaKind &&
                            !files(mediaKind).some((f) => d.data.kind !== "gui" && f.rel_path === d.data.path),
                        )
                        .map((d) => (
                          <div key={d.id} className="aw-item-row-wrap">
                            <button
                              type="button"
                              className="aw-item-main"
                              title="원본 파일을 찾지 못한 작업본"
                              onClick={() => {
                                setBrowserOpen(false);
                                void chooseDraft(d);
                              }}
                            >
                              <span>⚠</span>
                              <span className="truncate">{d.name}</span>
                            </button>
                            <button
                              type="button"
                              className="win98-btn-compact !min-h-[22px] !px-1.5 text-[10px] shrink-0"
                              aria-label={`${d.name} 작업본 삭제`}
                              disabled={w.busy}
                              onClick={() => void deleteOrphanDraft(d)}
                            >
                              삭제
                            </button>
                          </div>
                        ))}

                      {activeItems.length === 0 ? (
                        <div className="p-3 text-center text-[11px] ui-muted space-y-2">
                          <div>{q.trim() ? "검색 결과가 없습니다" : "폴더가 비어 있습니다"}</div>
                          <button
                            type="button"
                            className="win98-btn-compact !min-h-[22px] !px-2 text-[10.5px]"
                            onClick={() => triggerImport(mediaKind)}
                          >
                            + 이 폴더에 가져오기
                          </button>
                        </div>
                      ) : mediaKind === "image" && imgViewMode === "grid" ? (
                        <div className="aw-side-grid">
                          {activeItems.map((f) => {
                            const base = f.rel_path.split("/").pop() ?? f.rel_path;
                            const hasDraft = draftPaths.has(f.rel_path);
                            return (
                              <button
                                key={"spec" in f ? `${f.rel_path}\n${f.spec}` : f.rel_path}
                                type="button"
                                data-arrival-key={`image:${f.rel_path}`}
                                draggable
                                onDragStart={(e) => {
                                  const payload = {
                                    kind: "image",
                                    spec: "spec" in f ? f.spec : base,
                                    relPath: f.rel_path,
                                    isBg: "tag" in f && f.tag === "bg",
                                  };
                                  e.dataTransfer.setData(RENPY_ASSET_MIME, JSON.stringify(payload));
                                  e.dataTransfer.setData(
                                    RENPY_ASSET_MOVE_MIME,
                                    JSON.stringify({ kind: "image", relPath: f.rel_path }),
                                  );
                                  e.dataTransfer.effectAllowed = "copyMove";
                                }}
                                aria-pressed={data.kind === "image" && data.path === f.rel_path}
                                title={f.rel_path}
                                onContextMenu={(e) => handleAssetContextMenu(e, "image", f.rel_path)}
                                onClick={() => handleOpenMedia("image", f.rel_path)}
                                className="aw-side-thumb-card"
                              >
                                <span className="aw-side-thumb checkerboard-bg">
                                  <img loading="lazy" src={assetUrl(f.abs_path) ?? undefined} alt="" />
                                </span>
                                <span className="block text-[10px] truncate w-full text-center px-1">
                                  {base}
                                  {hasDraft ? " · 보정" : ""}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        activeItems.map((f) => {
                          const base = f.rel_path.split("/").pop() ?? f.rel_path;
                          const hasDraft = draftPaths.has(f.rel_path);
                          return (
                            <div
                              key={"spec" in f ? `${f.rel_path}\n${f.spec}` : f.rel_path}
                              data-arrival-key={`${mediaKind}:${f.rel_path}`}
                              className={`aw-item-row-wrap ${data.kind === mediaKind && data.path === f.rel_path ? "is-selected" : ""}`}
                              draggable
                              onDragStart={(e) => {
                                const payload =
                                  "spec" in f
                                    ? { kind: "image", spec: f.spec, relPath: f.rel_path, isBg: f.tag === "bg" }
                                    : { kind: "audio", name: f.name, relPath: f.rel_path };
                                e.dataTransfer.setData(RENPY_ASSET_MIME, JSON.stringify(payload));
                                e.dataTransfer.setData(
                                  RENPY_ASSET_MOVE_MIME,
                                  JSON.stringify({ kind: mediaKind, relPath: f.rel_path }),
                                );
                                e.dataTransfer.effectAllowed = "copyMove";
                              }}
                              onContextMenu={(e) => handleAssetContextMenu(e, mediaKind, f.rel_path)}
                            >
                              <button
                                type="button"
                                className="aw-item-main"
                                aria-pressed={data.kind === mediaKind && data.path === f.rel_path}
                                title={f.rel_path}
                                onClick={() => handleOpenMedia(mediaKind, f.rel_path)}
                              >
                                {mediaKind === "image" ? (
                                  <img loading="lazy" src={assetUrl(f.abs_path) ?? undefined} alt="" />
                                ) : (
                                  <SilkIcon name="sound" size={14} />
                                )}
                                <span className="truncate flex-1">{base}</span>
                                {hasDraft && <small className="ui-status-pill is-info !py-0 !px-1 text-[9px]">보정</small>}
                              </button>
                              <button
                                type="button"
                                className="aw-item-move-btn"
                                title="폴더 이동…"
                                aria-label={`${base} 폴더 이동`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openMoveDialog(mediaKind, f.rel_path);
                                }}
                              >
                                <SilkIcon name="folder_go" size={12} />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>,
          slots.asset_list,
        )}

      {browserOpen && activeTab !== "gui" && slots.asset_stage &&
        createPortal(
          <AssetBrowserGrid
            kind={mediaKind}
            tree={activeTree}
            selectedFolder={activeFolder}
            includeSubfolders={includeSubs}
            query={q}
            items={activeItems}
            draftPaths={draftPaths}
            activeRelPath={data.kind === mediaKind ? data.path : null}
            onSelectFolder={(folder) => setSelectedFolders((prev) => ({ ...prev, [mediaKind]: folder }))}
            onToggleSubfolders={setIncludeSubs}
            onOpenAsset={handleOpenMedia}
            onRequestMove={openMoveDialog}
            onDropMove={handleDropMove}
            onRequestNewFolder={(parent) => openNewFolderDialog(mediaKind, parent)}
            onRequestImport={(folder) => triggerImport(mediaKind, folder)}
            onCloseBrowser={() => setBrowserOpen(false)}
          />,
          slots.asset_stage,
        )}

      {gui ? (
        <GuiDesignerView
          key={current.id}
          tools={tools}
          stageHidden={browserOpen && activeTab !== "gui"}
        />
      ) : mediaSource ? (
        <AssetEditor
          key={current.id + mediaSource.rel_path + mediaSource.abs_path.slice(-48)}
          asset={mediaSource}
          stageHidden={browserOpen && activeTab !== "gui"}
        />
      ) : (
        <>
          {slots.asset_stage && !(browserOpen && activeTab !== "gui") &&
            createPortal(
              <div className="m-auto p-4 text-center ui-muted">
                원본을 찾지 못했습니다. 위에서 원본을 다시 연결하세요.
              </div>,
              slots.asset_stage,
            )}
          {slots.asset_inspector &&
            createPortal(
              <div className="m-auto p-4 text-center ui-muted text-[11px]">
                연결된 에셋이 없습니다.
              </div>,
              slots.asset_inspector,
            )}
        </>
      )}

      {!gui && slots.asset_code &&
        createPortal(
          <div className="m-auto p-4 text-center ui-muted text-[11px]">
            GUI 시안을 선택하면 CSS · Ren&apos;Py 코드가 표시됩니다.
          </div>,
          slots.asset_code,
        )}
    </div>
  );
}
