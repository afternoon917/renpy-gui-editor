import { useEffect, useMemo, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing, isTextInputElement } from "../lib/a11y";
import { assetUrl } from "../lib/api";
import type { ImageAsset } from "../lib/types";
import { useEditorStore, type SidebarTab } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";

export type DraggedAssetPayload =
  | { kind: "image"; spec: string; relPath: string; isBg: boolean }
  | { kind: "audio"; relPath: string; name: string }
  | { kind: "character"; varName: string; displayName: string };

export const RENPY_ASSET_MIME = "application/x-renpy-asset";

interface FlatTreeNode {
  id: string;
  label: string;
  parentId: string | null;
  kind: "script" | "label" | "tl-folder";
  relPath?: string;
  line?: number;
  hasChildren?: boolean;
}

export function AssetSidebar() {
  const {
    projectIndex,
    allScriptContents,
    activeFile,
    cursorLine,
    blocks,
    sidebarTab,
    setSidebarTab,
    openFile,
    applyEdit,
    openImageLightbox,
    setStatus,
  } = useEditorStore();

  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const requestFocus = useUiOverlayStore((s) => s.requestFocus);
  const focusRequest = useUiOverlayStore((s) => s.focusRequest);

  const [query, setQuery] = useState("");
  const [imageFilter, setImageFilter] = useState<"game" | "gui" | "all">("game");
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>({});
  const [focusedTreeId, setFocusedTreeId] = useState<string>("");
  const [focusedImgIdx, setFocusedImgIdx] = useState(0);
  const [focusedAudioIdx, setFocusedAudioIdx] = useState(0);
  const [focusedCharIdx, setFocusedCharIdx] = useState(0);
  const [playingAudio, setPlayingAudio] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [showAddChar, setShowAddChar] = useState(false);
  const [newVar, setNewVar] = useState("e");
  const [newName, setNewName] = useState("Eileen");
  const [newColor, setNewColor] = useState("#ffd89b");
  const [newImgTag, setNewImgTag] = useState("");

  // Auto-expand active file in tree when switching scripts
  useEffect(() => {
    if (!activeFile) return;
    setExpandedPaths((prev) => (prev[activeFile] === undefined ? { ...prev, [activeFile]: true } : prev));
    if (!focusedTreeId) setFocusedTreeId(`file:${activeFile}`);
  }, [activeFile]);

  // Respond to cross-pane focus request
  useEffect(() => {
    if (focusRequest?.target !== "sidebar") return;
    const preferred = bodyRef.current?.querySelector<HTMLElement>("[data-pane-focus]");
    preferred?.focus();
  }, [focusRequest]);

  const activeIndent = blocks.find((b) => cursorLine >= b.start_line && cursorLine <= b.end_line)?.indent ?? 4;

  const insertAtCursor = async (patch: Parameters<typeof applyEdit>[0]) => {
    await applyEdit(patch, cursorLine + 1);
  };

  const toggleAudioPreview = (relPath: string, absPath: string) => {
    const url = assetUrl(absPath, projectIndex?.game_path);
    if (!url) return;
    if (playingAudio === relPath) {
      audioRef.current?.pause();
      setPlayingAudio(null);
      return;
    }
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(url);
    audio.onended = () => setPlayingAudio(null);
    audio.play().catch(() => setPlayingAudio(null));
    audioRef.current = audio;
    setPlayingAudio(relPath);
  };

  const handleAddCharacter = async () => {
    if (!newVar.trim() || !newName.trim()) return;
    await applyEdit(
      {
        op: "insert_kind_after",
        after_line: 0,
        indent: 0,
        kind: {
          type: "define_character",
          var_name: newVar.trim(),
          display_name: newName.trim(),
          color: newColor.trim() || null,
          image_tag: newImgTag.trim() || null,
        },
      },
      1,
    );
    setShowAddChar(false);
    setNewVar("");
    setNewName("");
    setNewImgTag("");
  };

  const mainScripts = useMemo(
    () => (projectIndex?.scripts ?? []).filter((s) => !s.rel_path.startsWith("tl/")),
    [projectIndex?.scripts],
  );
  const tlScripts = useMemo(
    () => (projectIndex?.scripts ?? []).filter((s) => s.rel_path.startsWith("tl/")),
    [projectIndex?.scripts],
  );

  const isExpanded = (key: string, defaultOpen = false): boolean =>
    expandedPaths[key] !== undefined ? expandedPaths[key] : defaultOpen;

  const toggleExpanded = (key: string, defaultOpen = false) => {
    setExpandedPaths((prev) => ({ ...prev, [key]: !isExpanded(key, defaultOpen) }));
  };

  // Flat visible tree nodes for WAI-ARIA Tree View keyboard navigation
  const visibleTreeNodes = useMemo<FlatTreeNode[]>(() => {
    const out: FlatTreeNode[] = [];
    for (const sc of mainScripts) {
      const id = `file:${sc.rel_path}`;
      const hasChildren = sc.labels.length > 0;
      const open = isExpanded(sc.rel_path, sc.rel_path === activeFile);
      out.push({ id, label: sc.rel_path, parentId: null, kind: "script", relPath: sc.rel_path, hasChildren });
      if (hasChildren && open) {
        for (const lbl of sc.labels) {
          out.push({
            id: `lbl:${sc.rel_path}:${lbl.name}:${lbl.line}`,
            label: lbl.name,
            parentId: id,
            kind: "label",
            relPath: sc.rel_path,
            line: lbl.line,
          });
        }
      }
    }
    if (tlScripts.length > 0) {
      const tlOpen = isExpanded("__tl__", false);
      out.push({ id: "folder:__tl__", label: "tl/", parentId: null, kind: "tl-folder", hasChildren: true });
      if (tlOpen) {
        for (const sc of tlScripts) {
          out.push({
            id: `file:${sc.rel_path}`,
            label: sc.rel_path,
            parentId: "folder:__tl__",
            kind: "script",
            relPath: sc.rel_path,
            hasChildren: false,
          });
        }
      }
    }
    return out;
  }, [mainScripts, tlScripts, expandedPaths, activeFile]);

  const effectiveFocusedTreeId = visibleTreeNodes.some((n) => n.id === focusedTreeId)
    ? focusedTreeId
    : (visibleTreeNodes[0]?.id ?? "");

  const focusTreeEl = (id: string) => {
    setFocusedTreeId(id);
    window.setTimeout(() => {
      const el = bodyRef.current?.querySelector<HTMLElement>(`[data-tree-id="${CSS.escape(id)}"]`);
      el?.focus();
    }, 0);
  };

  const onTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    const idx = visibleTreeNodes.findIndex((n) => n.id === effectiveFocusedTreeId);
    const node = visibleTreeNodes[idx];
    if (!node) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      const nextIdx = computeRovingIndex(idx, visibleTreeNodes.length, e.key, {
        orientation: "vertical",
        wrap: false,
      });
      if (nextIdx !== null) {
        e.preventDefault();
        focusTreeEl(visibleTreeNodes[nextIdx].id);
      }
      return;
    }

    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (node.kind === "tl-folder") {
        if (!isExpanded("__tl__", false)) toggleExpanded("__tl__", false);
        else if (visibleTreeNodes[idx + 1]?.parentId === node.id) focusTreeEl(visibleTreeNodes[idx + 1].id);
      } else if (node.kind === "script" && node.hasChildren && node.relPath) {
        if (!isExpanded(node.relPath, node.relPath === activeFile)) {
          toggleExpanded(node.relPath, node.relPath === activeFile);
        } else if (visibleTreeNodes[idx + 1]?.parentId === node.id) {
          focusTreeEl(visibleTreeNodes[idx + 1].id);
        }
      }
      return;
    }

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (node.kind === "tl-folder" && isExpanded("__tl__", false)) {
        toggleExpanded("__tl__", false);
      } else if (node.kind === "script" && node.hasChildren && node.relPath && isExpanded(node.relPath, node.relPath === activeFile)) {
        toggleExpanded(node.relPath, node.relPath === activeFile);
      } else if (node.parentId) {
        focusTreeEl(node.parentId);
      }
      return;
    }

    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (node.kind === "tl-folder") toggleExpanded("__tl__", false);
      else if (node.kind === "script" && node.relPath) {
        void openFile(node.relPath);
        if (e.key === "Enter") requestFocus("code");
      } else if (node.kind === "label" && node.relPath && node.line) {
        void openFile(node.relPath, node.line);
        if (e.key === "Enter") requestFocus("code");
      }
      return;
    }

    if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
      e.preventDefault();
      const target = bodyRef.current?.querySelector<HTMLElement>(`[data-tree-id="${CSS.escape(node.id)}"]`);
      const rect = target?.getBoundingClientRect();
      openTreeContextMenu(node, rect ? rect.left + 20 : 80, rect ? rect.bottom : 120, target);
      return;
    }

    // Typeahead
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && /[a-zA-Z0-9가-힣]/.test(e.key)) {
      const ch = e.key.toLowerCase();
      for (let off = 1; off <= visibleTreeNodes.length; off++) {
        const cand = visibleTreeNodes[(idx + off) % visibleTreeNodes.length];
        if (cand.label.toLowerCase().startsWith(ch)) {
          focusTreeEl(cand.id);
          break;
        }
      }
    }
  };

  const openTreeContextMenu = (
    node: FlatTreeNode,
    x: number,
    y: number,
    triggerEl?: HTMLElement | null,
  ) => {
    if (node.kind === "tl-folder") {
      openContextMenu({
        x,
        y,
        label: "번역 폴더 메뉴",
        triggerEl,
        items: [
          {
            id: "toggle-tl",
            label: isExpanded("__tl__", false) ? "폴더 접기" : "폴더 펼치기",
            icon: "folder_go",
            onSelect: () => toggleExpanded("__tl__", false),
          },
        ],
      });
      return;
    }
    openContextMenu({
      x,
      y,
      label: `${node.label} 메뉴`,
      triggerEl,
      items: [
        {
          id: "open-item",
          label: node.kind === "label" ? `라벨로 이동 (L${node.line})` : "파일 열기",
          shortcut: "Enter",
          icon: node.kind === "label" ? "flag_purple" : "page_white_code",
          onSelect: () => {
            if (node.relPath) void openFile(node.relPath, node.line);
            requestFocus("code");
          },
        },
        ...(node.kind === "label"
          ? [
              {
                id: "copy-label",
                label: "jump 구문 복사",
                icon: "page_copy" as const,
                onSelect: () => {
                  const text = `jump ${node.label}`;
                  void navigator.clipboard?.writeText(text).catch(() => {});
                  setStatus(`복사됨: ${text}`);
                },
              },
            ]
          : [
              {
                id: "copy-path",
                label: "파일 경로 복사",
                icon: "page_copy" as const,
                onSelect: () => {
                  if (node.relPath) {
                    void navigator.clipboard?.writeText(node.relPath).catch(() => {});
                    setStatus(`복사됨: ${node.relPath}`);
                  }
                },
              },
            ]),
      ],
    });
  };

  const filteredImages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (projectIndex?.images ?? []).filter((img) => {
      if (imageFilter === "game" && img.is_gui) return false;
      if (imageFilter === "gui" && !img.is_gui) return false;
      if (!q) return true;
      return img.spec.toLowerCase().includes(q) || img.rel_path.toLowerCase().includes(q);
    });
  }, [projectIndex?.images, imageFilter, query]);

  const gameImgCount = (projectIndex?.images ?? []).filter((i) => !i.is_gui).length;
  const guiImgCount = (projectIndex?.images ?? []).filter((i) => i.is_gui).length;

  const charCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [file, text] of Object.entries(allScriptContents)) {
      if (file.startsWith("tl/")) continue;
      for (const ch of projectIndex?.characters ?? []) {
        const re = new RegExp(`^\\s*${ch.var_name}\\s+["']`, "gm");
        const m = text.match(re);
        map[ch.var_name] = (map[ch.var_name] ?? 0) + (m?.length ?? 0);
      }
    }
    return map;
  }, [allScriptContents, projectIndex?.characters]);

  const setDragPayload = (e: React.DragEvent, payload: DraggedAssetPayload) => {
    e.dataTransfer.setData(RENPY_ASSET_MIME, JSON.stringify(payload));
    e.dataTransfer.effectAllowed = "copy";
  };

  const tabs: { id: SidebarTab; label: string; icon: SilkIconName }[] = [
    { id: "files", label: "스크립트", icon: "script" },
    { id: "images", label: "이미지", icon: "images" },
    { id: "audio", label: "오디오", icon: "music" },
    { id: "characters", label: "캐릭터", icon: "group" },
  ];

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (isImeComposing(e)) return;
    const nextIdx = computeRovingIndex(idx, tabs.length, e.key, { orientation: "horizontal", wrap: true });
    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = tabs[nextIdx].id;
      setSidebarTab(targetTab);
      tabRefs.current[targetTab]?.focus();
    }
  };

  const openImageContextMenu = (img: ImageAsset, x: number, y: number, triggerEl?: HTMLElement | null) => {
    openContextMenu({
      x,
      y,
      label: `${img.spec} 메뉴`,
      triggerEl,
      items: [
        {
          id: "img-lightbox",
          label: "크게 보기 (Lightbox)",
          shortcut: "Enter",
          icon: "magnifier_zoom_in",
          onSelect: () => openImageLightbox(img),
        },
        {
          id: "img-copy",
          label: "이미지 태그 복사",
          icon: "page_copy",
          onSelect: () => {
            void navigator.clipboard?.writeText(img.spec).catch(() => {});
            setStatus(`이미지 태그 복사됨: ${img.spec}`);
          },
        },
        { type: "separator" },
        {
          id: "img-scene",
          label: "scene으로 삽입 (fade)",
          icon: "image",
          onSelect: () =>
            void insertAtCursor({
              op: "insert_kind_after",
              after_line: cursorLine,
              indent: activeIndent,
              kind: { type: "scene", image_spec: img.spec, transition: "fade" },
            }),
        },
        ...(["left", "center", "right"] as const).map((pos) => ({
          id: `img-show-${pos}`,
          label: `show (${pos === "left" ? "좌" : pos === "center" ? "중" : "우"}) 삽입`,
          icon: "user" as const,
          onSelect: () =>
            void insertAtCursor({
              op: "insert_kind_after",
              after_line: cursorLine,
              indent: activeIndent,
              kind: { type: "show", image_spec: img.spec, position: pos, transition: "dissolve" },
            }),
        })),
      ],
    });
  };

  const renderImageCard = (img: ImageAsset, idx: number) => {
    const url = assetUrl(img.abs_path, projectIndex?.game_path);
    const isBg = img.tag === "bg";
    const isFocused = idx === focusedImgIdx;
    return (
      <div
        key={img.rel_path}
        role="option"
        aria-selected={isFocused}
        aria-label={`${img.spec} (${isBg ? "배경" : "스프라이트"})`}
        tabIndex={isFocused ? 0 : -1}
        data-img-idx={idx}
        data-pane-focus={isFocused ? "" : undefined}
        draggable
        onFocus={() => setFocusedImgIdx(idx)}
        onDragStart={(e) => setDragPayload(e, { kind: "image", spec: img.spec, relPath: img.rel_path, isBg })}
        onContextMenu={(e) => {
          e.preventDefault();
          setFocusedImgIdx(idx);
          openImageContextMenu(img, e.clientX, e.clientY, e.currentTarget);
        }}
        className="win98-raised p-1 space-y-1 cursor-grab active:cursor-grabbing ui-focus-inset"
        title="클릭: 크게 보기 · 코드로 드래그: 삽입 추천 · 우클릭: 메뉴"
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={() => openImageLightbox(img)}
          className={`win98-plain-btn relative w-full h-20 win98-inset overflow-hidden flex items-center justify-center group ${
            isBg ? "bg-[#222]" : "checkerboard-bg"
          }`}
        >
          {url ? (
            <img
              src={url}
              alt={img.spec}
              draggable={false}
              className={isBg ? "w-full h-full object-cover" : "h-full object-contain"}
            />
          ) : (
            <SilkIcon name="picture" size={16} />
          )}
          <span className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 px-1 py-0.5 ui-tip text-[9px] flex items-center gap-0.5 shadow-sm transition-opacity">
            <SilkIcon name="magnifier_zoom_in" size={11} />
            확대
          </span>
        </button>

        <div className="px-0.5 text-[10.5px] font-bold font-mono text-[var(--ui-accent)] truncate" title={img.spec}>
          {img.spec}
        </div>

        <div className="flex gap-1">
          <button
            type="button"
            tabIndex={-1}
            className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px]"
            onClick={() =>
              void insertAtCursor({
                op: "insert_kind_after",
                after_line: cursorLine,
                indent: activeIndent,
                kind: { type: "scene", image_spec: img.spec, transition: "fade" },
              })
            }
          >
            scene
          </button>
          {(["left", "center", "right"] as const).map((pos) => (
            <button
              key={pos}
              type="button"
              tabIndex={-1}
              className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px]"
              onClick={() =>
                void insertAtCursor({
                  op: "insert_kind_after",
                  after_line: cursorLine,
                  indent: activeIndent,
                  kind: { type: "show", image_spec: img.spec, position: pos, transition: "dissolve" },
                })
              }
            >
              {pos === "left" ? "좌" : pos === "center" ? "중" : "우"}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const audioList = projectIndex?.audio ?? [];
  const charList = projectIndex?.characters ?? [];

  const onSidebarKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e) || isTextInputElement(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const keyMap: Record<string, SidebarTab> = { "1": "files", "2": "images", "3": "audio", "4": "characters" };
    if (keyMap[e.key]) {
      e.preventDefault();
      const targetTab = keyMap[e.key];
      setSidebarTab(targetTab);
      window.setTimeout(() => tabRefs.current[targetTab]?.focus(), 0);
    } else if (e.key === "/") {
      e.preventDefault();
      setSidebarTab("images");
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  };

  return (
    <div
      onKeyDown={onSidebarKeyDown}
      className="w-full h-full min-h-0 min-w-0 bg-[var(--ui-surface)] flex flex-col p-1 gap-1 overflow-hidden"
    >
      {/* APG Tablist */}
      <div role="tablist" aria-label="탐색기 탭" className="grid grid-cols-4 gap-0.5 shrink-0">
        {tabs.map((t, idx) => {
          const active = sidebarTab === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              id={`sidebar-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`sidebar-panel-${t.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setSidebarTab(t.id)}
              onKeyDown={(e) => onTabKeyDown(e, idx)}
              className={`win98-btn-compact flex-col !py-1 !px-0.5 !gap-0.5 text-[10px] ${
                active ? "is-active text-[var(--ui-accent)]" : ""
              }`}
            >
              <SilkIcon name={t.icon} size={13} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tabpanel Body */}
      <div
        id={`sidebar-panel-${sidebarTab}`}
        ref={bodyRef}
        role="tabpanel"
        aria-labelledby={`sidebar-tab-${sidebarTab}`}
        onKeyDown={(e) => {
          if (sidebarTab === "images" && e.key === "/" && !isTextInputElement(e.target) && !isImeComposing(e)) {
            e.preventDefault();
            searchInputRef.current?.focus();
          }
        }}
        className="flex-1 min-h-0 overflow-y-auto win98-inset p-1.5 space-y-1.5"
      >
        {sidebarTab === "files" && (
          <div className="space-y-1">
            <div className="text-[10px] font-bold text-[var(--ui-accent)] px-1 flex items-center gap-1 border-b border-[var(--ui-border)] pb-1">
              <SilkIcon name="folder" size={12} />
              <span>game/ 스크립트 ({mainScripts.length})</span>
            </div>

            <div role="tree" aria-label="스크립트 및 라벨 트리" onKeyDown={onTreeKeyDown} className="space-y-0.5">
              {mainScripts.map((script) => {
                const fileId = `file:${script.rel_path}`;
                const isOpenFile = script.rel_path === activeFile;
                const hasLabels = script.labels.length > 0;
                const expanded = isExpanded(script.rel_path, isOpenFile);
                const fileNode: FlatTreeNode = {
                  id: fileId,
                  label: script.rel_path,
                  parentId: null,
                  kind: "script",
                  relPath: script.rel_path,
                  hasChildren: hasLabels,
                };
                return (
                  <div key={script.rel_path} role="none">
                    <div
                      role="treeitem"
                      data-tree-id={fileId}
                      data-pane-focus={effectiveFocusedTreeId === fileId ? "" : undefined}
                      aria-selected={isOpenFile}
                      aria-expanded={hasLabels ? expanded : undefined}
                      tabIndex={effectiveFocusedTreeId === fileId ? 0 : -1}
                      onFocus={() => setFocusedTreeId(fileId)}
                      onClick={() => {
                        setFocusedTreeId(fileId);
                        void openFile(script.rel_path);
                      }}
                      onDoubleClick={() => {
                        void openFile(script.rel_path);
                        requestFocus("code");
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setFocusedTreeId(fileId);
                        openTreeContextMenu(fileNode, e.clientX, e.clientY, e.currentTarget);
                      }}
                      className={`w-full text-left px-1 py-1 text-[11px] flex items-center gap-1 rounded-sm cursor-pointer ui-focus-inset ${
                        isOpenFile
                          ? "bg-[var(--ui-selection-bg)] text-[var(--ui-selection-text)] font-bold"
                          : "text-[var(--ui-text)] ui-row-hover"
                      }`}
                    >
                      {hasLabels ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={expanded ? "접기" : "펼치기"}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpanded(script.rel_path, isOpenFile);
                          }}
                          className="win98-plain-btn w-3.5 h-3.5 inline-flex items-center justify-center shrink-0 text-[10px]"
                        >
                          {expanded ? "▾" : "▸"}
                        </button>
                      ) : (
                        <span className="w-3.5 shrink-0" />
                      )}
                      <SilkIcon name="page_white_code" size={12} />
                      <span className="truncate">{script.rel_path}</span>
                    </div>

                    {hasLabels && expanded && (
                      <div role="group" className="pl-4 space-y-0.5 border-l border-dotted border-[var(--ui-border-strong)] ml-2.5 mt-0.5">
                        {script.labels.map((lbl) => {
                          const lblId = `lbl:${script.rel_path}:${lbl.name}:${lbl.line}`;
                          const lblNode: FlatTreeNode = {
                            id: lblId,
                            label: lbl.name,
                            parentId: fileId,
                            kind: "label",
                            relPath: script.rel_path,
                            line: lbl.line,
                          };
                          return (
                            <div
                              key={lblId}
                              role="treeitem"
                              data-tree-id={lblId}
                              data-pane-focus={effectiveFocusedTreeId === lblId ? "" : undefined}
                              aria-selected={isOpenFile && cursorLine >= lbl.line && cursorLine < lbl.line + 1}
                              tabIndex={effectiveFocusedTreeId === lblId ? 0 : -1}
                              onFocus={() => setFocusedTreeId(lblId)}
                              onClick={() => {
                                setFocusedTreeId(lblId);
                                void openFile(script.rel_path, lbl.line);
                              }}
                              onDoubleClick={() => {
                                void openFile(script.rel_path, lbl.line);
                                requestFocus("code");
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setFocusedTreeId(lblId);
                                openTreeContextMenu(lblNode, e.clientX, e.clientY, e.currentTarget);
                              }}
                              className="w-full text-left px-1.5 py-0.5 text-[11px] text-[var(--ui-text-muted)] hover:bg-[var(--ui-selection-bg)] hover:text-[var(--ui-selection-text)] flex items-center justify-between gap-1 rounded-sm cursor-pointer ui-focus-inset"
                            >
                              <span className="flex items-center gap-1 truncate">
                                <SilkIcon name="flag_purple" size={11} />
                                <span className="truncate">{lbl.name}</span>
                              </span>
                              <span className="text-[9px] font-mono opacity-75">L{lbl.line}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {tlScripts.length > 0 && (
                <div role="none" className="pt-1 border-t border-[var(--ui-border)] mt-1">
                  <div
                    role="treeitem"
                    data-tree-id="folder:__tl__"
                    data-pane-focus={effectiveFocusedTreeId === "folder:__tl__" ? "" : undefined}
                    aria-selected={false}
                    aria-expanded={isExpanded("__tl__", false)}
                    tabIndex={effectiveFocusedTreeId === "folder:__tl__" ? 0 : -1}
                    onFocus={() => setFocusedTreeId("folder:__tl__")}
                    onClick={() => toggleExpanded("__tl__", false)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openTreeContextMenu(
                        { id: "folder:__tl__", label: "tl/", parentId: null, kind: "tl-folder", hasChildren: true },
                        e.clientX,
                        e.clientY,
                        e.currentTarget,
                      );
                    }}
                    className="w-full text-left px-1 py-1 text-[11px] text-[var(--ui-text-muted)] ui-row-hover flex items-center gap-1 rounded-sm cursor-pointer ui-focus-inset"
                  >
                    <span className="w-3.5 text-center text-[10px]">{isExpanded("__tl__", false) ? "▾" : "▸"}</span>
                    <SilkIcon name="folder_go" size={12} />
                    <span>번역 파일 tl/ ({tlScripts.length})</span>
                  </div>
                  {isExpanded("__tl__", false) && (
                    <div role="group" className="pl-4 space-y-0.5 mt-0.5">
                      {tlScripts.map((sc) => {
                        const tlId = `file:${sc.rel_path}`;
                        return (
                          <div
                            key={tlId}
                            role="treeitem"
                            data-tree-id={tlId}
                            aria-selected={sc.rel_path === activeFile}
                            tabIndex={effectiveFocusedTreeId === tlId ? 0 : -1}
                            onFocus={() => setFocusedTreeId(tlId)}
                            onClick={() => void openFile(sc.rel_path)}
                            onDoubleClick={() => {
                              void openFile(sc.rel_path);
                              requestFocus("code");
                            }}
                            className={`w-full text-left px-1.5 py-0.5 text-[10px] flex items-center gap-1 rounded-sm cursor-pointer ui-focus-inset ${
                              sc.rel_path === activeFile
                                ? "bg-[var(--ui-selection-bg)] text-[var(--ui-selection-text)]"
                                : "text-[var(--ui-text-muted)] ui-row-hover"
                            }`}
                          >
                            <SilkIcon name="script" size={11} />
                            <span className="truncate">{sc.rel_path}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {sidebarTab === "images" && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <SilkIcon name="magnifier" size={12} />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="이미지 태그 검색"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    if (query) setQuery("");
                    else bodyRef.current?.querySelector<HTMLElement>("[data-img-idx='0']")?.focus();
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    bodyRef.current?.querySelector<HTMLElement>("[data-img-idx='0']")?.focus();
                  }
                }}
                placeholder="태그 검색 (/ 포커스)"
                className="flex-1 min-w-0 h-[22px] px-1.5"
              />
            </div>

            <div className="flex gap-1" role="group" aria-label="이미지 분류 필터">
              {(
                [
                  ["game", `게임 (${gameImgCount})`],
                  ["gui", `GUI (${guiImgCount})`],
                  ["all", "전체"],
                ] as const
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={imageFilter === mode}
                  onClick={() => {
                    setImageFilter(mode);
                    setFocusedImgIdx(0);
                  }}
                  className={`win98-btn-compact flex-1 !px-1 !min-h-[20px] text-[10px] ${
                    imageFilter === mode ? "is-active text-[var(--ui-accent)]" : ""
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div
              role="listbox"
              aria-label="이미지 에셋 목록"
              onKeyDown={(e) => {
                if (isImeComposing(e) || filteredImages.length === 0) return;
                const next = computeRovingIndex(focusedImgIdx, filteredImages.length, e.key, { orientation: "vertical" });
                if (next !== null) {
                  e.preventDefault();
                  setFocusedImgIdx(next);
                  const el = bodyRef.current?.querySelector<HTMLElement>(`[data-img-idx="${next}"]`);
                  el?.focus();
                  el?.scrollIntoView({ block: "nearest" });
                  return;
                }
                const current = filteredImages[focusedImgIdx];
                if (!current) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openImageLightbox(current);
                } else if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
                  e.preventDefault();
                  const el = bodyRef.current?.querySelector<HTMLElement>(`[data-img-idx="${focusedImgIdx}"]`);
                  const rect = el?.getBoundingClientRect();
                  openImageContextMenu(current, rect ? rect.left + 20 : 80, rect ? rect.top + 30 : 120, el);
                }
              }}
              className="space-y-1.5"
            >
              {filteredImages.map((img, idx) => renderImageCard(img, idx))}
              {filteredImages.length === 0 && (
                <div className="text-center text-[11px] ui-muted py-6">일치하는 이미지가 없습니다.</div>
              )}
            </div>
          </div>
        )}

        {sidebarTab === "audio" && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold text-[var(--ui-accent)] px-1 border-b border-[var(--ui-border)] pb-1">
              오디오 파일 ({audioList.length})
            </div>
            <div
              role="listbox"
              aria-label="오디오 에셋 목록"
              onKeyDown={(e) => {
                if (isImeComposing(e) || audioList.length === 0) return;
                const next = computeRovingIndex(focusedAudioIdx, audioList.length, e.key, { orientation: "vertical" });
                if (next !== null) {
                  e.preventDefault();
                  setFocusedAudioIdx(next);
                  bodyRef.current?.querySelector<HTMLElement>(`[data-audio-idx="${next}"]`)?.focus();
                  return;
                }
                const a = audioList[focusedAudioIdx];
                if (!a) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  toggleAudioPreview(a.rel_path, a.abs_path);
                } else if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
                  e.preventDefault();
                  const el = bodyRef.current?.querySelector<HTMLElement>(`[data-audio-idx="${focusedAudioIdx}"]`);
                  const rect = el?.getBoundingClientRect();
                  openContextMenu({
                    x: rect ? rect.left + 20 : 80,
                    y: rect ? rect.bottom : 120,
                    label: `${a.name} 메뉴`,
                    triggerEl: el,
                    items: [
                      {
                        id: "audio-play",
                        label: playingAudio === a.rel_path ? "미리듣기 정지" : "미리듣기 재생",
                        shortcut: "Enter",
                        icon: playingAudio === a.rel_path ? "control_stop_blue" : "control_play_blue",
                        onSelect: () => toggleAudioPreview(a.rel_path, a.abs_path),
                      },
                      {
                        id: "audio-bgm",
                        label: "BGM으로 삽입 (music)",
                        icon: "music",
                        onSelect: () =>
                          void insertAtCursor({
                            op: "insert_kind_after",
                            after_line: cursorLine,
                            indent: activeIndent,
                            kind: { type: "audio", action: "play", channel: "music", file: a.rel_path, fadein: "1.0", fadeout: null, loop_audio: null },
                          }),
                      },
                      {
                        id: "audio-sfx",
                        label: "효과음으로 삽입 (sound)",
                        icon: "sound",
                        onSelect: () =>
                          void insertAtCursor({
                            op: "insert_kind_after",
                            after_line: cursorLine,
                            indent: activeIndent,
                            kind: { type: "audio", action: "play", channel: "sound", file: a.rel_path, fadein: null, fadeout: null, loop_audio: null },
                          }),
                      },
                    ],
                  });
                }
              }}
              className="space-y-1.5"
            >
              {audioList.map((a, idx) => {
                const isPlaying = playingAudio === a.rel_path;
                const isFocused = idx === focusedAudioIdx;
                return (
                  <div
                    key={a.rel_path}
                    role="option"
                    aria-selected={isFocused}
                    tabIndex={isFocused ? 0 : -1}
                    data-audio-idx={idx}
                    data-pane-focus={isFocused ? "" : undefined}
                    draggable
                    onFocus={() => setFocusedAudioIdx(idx)}
                    onDragStart={(e) => setDragPayload(e, { kind: "audio", relPath: a.rel_path, name: a.name })}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setFocusedAudioIdx(idx);
                      openContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        label: `${a.name} 메뉴`,
                        triggerEl: e.currentTarget,
                        items: [
                          {
                            id: "audio-play",
                            label: isPlaying ? "미리듣기 정지" : "미리듣기 재생",
                            shortcut: "Enter",
                            icon: isPlaying ? "control_stop_blue" : "control_play_blue",
                            onSelect: () => toggleAudioPreview(a.rel_path, a.abs_path),
                          },
                          {
                            id: "audio-bgm",
                            label: "BGM으로 삽입 (music)",
                            icon: "music",
                            onSelect: () =>
                              void insertAtCursor({
                                op: "insert_kind_after",
                                after_line: cursorLine,
                                indent: activeIndent,
                                kind: { type: "audio", action: "play", channel: "music", file: a.rel_path, fadein: "1.0", fadeout: null, loop_audio: null },
                              }),
                          },
                          {
                            id: "audio-sfx",
                            label: "효과음으로 삽입 (sound)",
                            icon: "sound",
                            onSelect: () =>
                              void insertAtCursor({
                                op: "insert_kind_after",
                                after_line: cursorLine,
                                indent: activeIndent,
                                kind: { type: "audio", action: "play", channel: "sound", file: a.rel_path, fadein: null, fadeout: null, loop_audio: null },
                              }),
                          },
                        ],
                      });
                    }}
                    className="win98-raised p-1.5 space-y-1 cursor-grab active:cursor-grabbing ui-focus-inset"
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        tabIndex={-1}
                        className="win98-btn-compact !px-1 !min-h-[20px]"
                        onClick={() => toggleAudioPreview(a.rel_path, a.abs_path)}
                        aria-label={isPlaying ? "미리듣기 정지" : "미리듣기 재생"}
                        title={isPlaying ? "미리듣기 정지" : "미리듣기 재생"}
                      >
                        <SilkIcon name={isPlaying ? "control_stop_blue" : "control_play_blue"} size={12} />
                      </button>
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold truncate">{a.name}</div>
                        <div className="text-[9px] ui-muted font-mono truncate">{a.rel_path}</div>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        tabIndex={-1}
                        className="win98-btn-compact flex-1 !min-h-[18px] text-[9.5px]"
                        onClick={() =>
                          void insertAtCursor({
                            op: "insert_kind_after",
                            after_line: cursorLine,
                            indent: activeIndent,
                            kind: { type: "audio", action: "play", channel: "music", file: a.rel_path, fadein: "1.0", fadeout: null, loop_audio: null },
                          })
                        }
                      >
                        <SilkIcon name="music" size={11} /> BGM
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        className="win98-btn-compact flex-1 !min-h-[18px] text-[9.5px]"
                        onClick={() =>
                          void insertAtCursor({
                            op: "insert_kind_after",
                            after_line: cursorLine,
                            indent: activeIndent,
                            kind: { type: "audio", action: "play", channel: "sound", file: a.rel_path, fadein: null, fadeout: null, loop_audio: null },
                          })
                        }
                      >
                        <SilkIcon name="sound" size={11} /> 효과음
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {sidebarTab === "characters" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5 border-b border-[var(--ui-border)] pb-1">
              <span className="text-[10px] font-bold text-[var(--ui-accent)]">
                캐릭터 ({charList.length})
              </span>
              <button
                type="button"
                aria-expanded={showAddChar}
                className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 text-[10px]"
                onClick={() => setShowAddChar((v) => !v)}
              >
                <SilkIcon name="add" size={11} /> 추가
              </button>
            </div>

            {showAddChar && (
              <div className="win98-raised p-1.5 space-y-1.5">
                <input value={newVar} onChange={(e) => setNewVar(e.target.value)} placeholder="변수명 (예: e)" className="w-full h-[22px] px-1" />
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="표시 이름 (예: Eileen)" className="w-full h-[22px] px-1" />
                <div className="flex gap-1">
                  <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} className="w-8 h-[22px]" aria-label="화자 이름 색상" />
                  <input value={newImgTag} onChange={(e) => setNewImgTag(e.target.value)} placeholder="이미지 태그(선택)" className="flex-1 min-w-0 h-[22px] px-1" />
                </div>
                <button type="button" className="win98-btn-compact w-full win98-btn-primary" onClick={() => void handleAddCharacter()}>
                  Character 정의 삽입
                </button>
              </div>
            )}

            <div
              role="listbox"
              aria-label="캐릭터 목록"
              onKeyDown={(e) => {
                if (isImeComposing(e) || charList.length === 0) return;
                const next = computeRovingIndex(focusedCharIdx, charList.length, e.key, { orientation: "vertical" });
                if (next !== null) {
                  e.preventDefault();
                  setFocusedCharIdx(next);
                  bodyRef.current?.querySelector<HTMLElement>(`[data-char-idx="${next}"]`)?.focus();
                  return;
                }
                const ch = charList[focusedCharIdx];
                if (!ch) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  void openFile(ch.file, ch.line);
                  requestFocus("code");
                }
              }}
              className="space-y-1.5"
            >
              {charList.map((ch, idx) => {
                const isFocused = idx === focusedCharIdx;
                return (
                  <div
                    key={`${ch.file}:${ch.var_name}:${ch.line}`}
                    role="option"
                    aria-selected={isFocused}
                    tabIndex={isFocused ? 0 : -1}
                    data-char-idx={idx}
                    data-pane-focus={isFocused ? "" : undefined}
                    draggable
                    onFocus={() => setFocusedCharIdx(idx)}
                    onDragStart={(e) =>
                      setDragPayload(e, { kind: "character", varName: ch.var_name, displayName: ch.display_name })
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setFocusedCharIdx(idx);
                      openContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        label: `${ch.display_name} 메뉴`,
                        triggerEl: e.currentTarget,
                        items: [
                          {
                            id: "char-def",
                            label: `정의 이동 (${ch.file}:L${ch.line})`,
                            shortcut: "Enter",
                            icon: "bullet_go",
                            onSelect: () => {
                              void openFile(ch.file, ch.line);
                              requestFocus("code");
                            },
                          },
                          {
                            id: "char-dlg",
                            label: "현재 줄 아래 대사 삽입",
                            icon: "comment",
                            onSelect: () =>
                              void insertAtCursor({
                                op: "insert_kind_after",
                                after_line: cursorLine,
                                indent: activeIndent,
                                kind: { type: "dialogue", speaker: ch.var_name, attrs: [], text: "새 대사", transition: null },
                              }),
                          },
                          {
                            id: "char-copy",
                            label: `변수명 복사 (${ch.var_name})`,
                            icon: "page_copy",
                            onSelect: () => {
                              void navigator.clipboard?.writeText(ch.var_name).catch(() => {});
                              setStatus(`복사됨: ${ch.var_name}`);
                            },
                          },
                        ],
                      });
                    }}
                    className="win98-raised p-1.5 space-y-1 cursor-grab active:cursor-grabbing ui-focus-inset"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 border border-[var(--ui-border-strong)] shrink-0"
                        style={{ backgroundColor: ch.color ?? "#808080" }}
                      />
                      <span className="text-[11px] font-bold truncate">{ch.display_name}</span>
                      <code className="ml-auto px-1 ui-code-chip text-[10px] text-[var(--ui-accent)]">
                        {ch.var_name}
                      </code>
                    </div>
                    <div className="flex items-center justify-between text-[10px] ui-muted">
                      <span>대사 {charCounts[ch.var_name] ?? 0}줄</span>
                      <button
                        type="button"
                        tabIndex={-1}
                        className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[10px]"
                        onClick={() => {
                          void openFile(ch.file, ch.line);
                          requestFocus("code");
                        }}
                      >
                        정의 (L{ch.line})
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
