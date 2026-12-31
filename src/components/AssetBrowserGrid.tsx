import { useEffect, useMemo, useRef, useState } from "react";
import { assetUrl } from "../lib/api";
import {
  listDirectChildFolders,
  parentDirOf,
  type FolderNode,
} from "../lib/assetFolders";
import type { AudioAsset, ImageAsset } from "../lib/types";
import { RENPY_ASSET_MIME } from "./AssetSidebar";
import { SilkIcon } from "./SilkIcon";

export const RENPY_ASSET_MOVE_MIME = "application/x-renpy-asset-move";

export type ThumbSize = "sm" | "md" | "lg";
export type BrowserSort = "name" | "folder";

interface AssetBrowserGridProps {
  kind: "image" | "audio";
  tree: FolderNode[];
  selectedFolder: string | null;
  includeSubfolders: boolean;
  query: string;
  items: (ImageAsset | AudioAsset)[];
  draftPaths: Set<string>;
  activeRelPath: string | null;
  onSelectFolder: (folder: string | null) => void;
  onToggleSubfolders: (next: boolean) => void;
  onOpenAsset: (kind: "image" | "audio", relPath: string) => void;
  onRequestMove: (kind: "image" | "audio", relPath: string) => void;
  onDropMove: (kind: "image" | "audio", fromRel: string, targetFolder: string) => void;
  onRequestNewFolder: (parentFolder: string) => void;
  onRequestImport: (targetFolder: string) => void;
  onCloseBrowser: () => void;
}

export function AssetBrowserGrid({
  kind,
  tree,
  selectedFolder,
  includeSubfolders,
  query,
  items,
  draftPaths,
  activeRelPath,
  onSelectFolder,
  onToggleSubfolders,
  onOpenAsset,
  onRequestMove,
  onDropMove,
  onRequestNewFolder,
  onRequestImport,
  onCloseBrowser,
}: AssetBrowserGridProps) {
  const [sortBy, setSortBy] = useState<BrowserSort>("name");
  const [thumbSize, setThumbSize] = useState<ThumbSize>("md");
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [playingPath, setPlayingPath] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (kind !== "audio" && audioRef.current) {
      audioRef.current.pause();
      setPlayingPath(null);
    }
  }, [kind]);

  const togglePlay = (asset: AudioAsset) => {
    if (playingPath === asset.rel_path) {
      audioRef.current?.pause();
      setPlayingPath(null);
      return;
    }
    const url = assetUrl(asset.abs_path);
    if (!url) return;
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.addEventListener("ended", () => setPlayingPath(null));
      audioRef.current.addEventListener("error", () => setPlayingPath(null));
    }
    audioRef.current.src = url;
    void audioRef.current.play().then(
      () => setPlayingPath(asset.rel_path),
      () => setPlayingPath(null),
    );
  };

  const breadcrumbs = useMemo(() => {
    if (selectedFolder === null) return [];
    if (selectedFolder === "") return [{ label: "game/ 루트", path: "" }];
    const parts = selectedFolder.split("/").filter(Boolean);
    const out: { label: string; path: string }[] = [];
    let cur = "";
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      out.push({ label: part, path: cur });
    }
    return out;
  }, [selectedFolder]);

  const childFolders = useMemo(
    () => (query.trim() ? [] : listDirectChildFolders(tree, selectedFolder)),
    [tree, selectedFolder, query],
  );

  const sortedItems = useMemo(() => {
    const copy = [...items];
    copy.sort((a, b) => {
      if (sortBy === "folder") {
        const da = parentDirOf(a.rel_path);
        const db = parentDirOf(b.rel_path);
        if (da !== db) return da.localeCompare(db, "ko");
      }
      const na = a.rel_path.split("/").pop() ?? a.rel_path;
      const nb = b.rel_path.split("/").pop() ?? b.rel_path;
      return na.localeCompare(nb, "ko");
    });
    return copy;
  }, [items, sortBy]);

  const targetImportFolder =
    selectedFolder !== null ? selectedFolder : kind === "image" ? "images" : "audio";

  const makeDropHandlers = (folderPath: string) => ({
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!e.dataTransfer.types.includes(RENPY_ASSET_MOVE_MIME)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropTarget !== folderPath) setDropTarget(folderPath);
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
        setDropTarget((cur) => (cur === folderPath ? null : cur));
      }
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      const raw = e.dataTransfer.getData(RENPY_ASSET_MOVE_MIME);
      setDropTarget(null);
      if (!raw) return;
      e.preventDefault();
      try {
        const parsed = JSON.parse(raw) as { kind: "image" | "audio"; relPath: string };
        if (parsed.kind === kind && parsed.relPath) {
          onDropMove(kind, parsed.relPath, folderPath);
        }
      } catch {
        /* ignore malformed payload */
      }
    },
  });

  const handleDragStart = (e: React.DragEvent<HTMLElement>, item: ImageAsset | AudioAsset) => {
    const scriptPayload =
      "spec" in item
        ? { kind: "image", spec: item.spec, relPath: item.rel_path, isBg: item.tag === "bg" }
        : { kind: "audio", name: item.name, relPath: item.rel_path };
    e.dataTransfer.setData(RENPY_ASSET_MIME, JSON.stringify(scriptPayload));
    e.dataTransfer.setData(RENPY_ASSET_MOVE_MIME, JSON.stringify({ kind, relPath: item.rel_path }));
    e.dataTransfer.effectAllowed = "copyMove";
  };

  return (
    <div className="aw-browser" data-thumb-size={thumbSize}>
      <div className="aw-browser-bar">
        <nav className="aw-breadcrumb" aria-label="폴더 경로">
          <button
            type="button"
            className={`aw-crumb ${selectedFolder === null ? "is-active" : ""}`}
            onClick={() => onSelectFolder(null)}
          >
            <SilkIcon name={kind === "image" ? "images" : "music"} size={13} />
            <span>{kind === "image" ? "전체 이미지" : "전체 오디오"}</span>
          </button>
          {breadcrumbs.map((c) => (
            <span key={c.path || "__root__"} className="flex items-center gap-1 min-w-0">
              <span className="ui-muted text-[11px]">/</span>
              <button
                type="button"
                className={`aw-crumb ${selectedFolder === c.path ? "is-active" : ""}`}
                onClick={() => onSelectFolder(c.path)}
                {...makeDropHandlers(c.path)}
              >
                {c.label}
              </button>
            </span>
          ))}
        </nav>

        <div className="flex flex-wrap items-center gap-1.5 ml-auto min-w-0 justify-end">
          {playingPath !== null && (
            <button
              type="button"
              className="win98-btn-compact is-active !min-h-[24px] !px-2 text-[11px]"
              onClick={() => {
                audioRef.current?.pause();
                setPlayingPath(null);
              }}
              title={`미리듣기 정지: ${playingPath}`}
            >
              <SilkIcon name="control_stop_blue" size={12} />
              <span>미리듣기 정지</span>
            </button>
          )}

          {selectedFolder !== null && (
            <button
              type="button"
              className={`win98-btn-compact !min-h-[24px] !px-2 text-[11px] ${includeSubfolders ? "is-active" : ""}`}
              aria-pressed={includeSubfolders}
              onClick={() => onToggleSubfolders(!includeSubfolders)}
              title="선택한 폴더 아래의 하위 폴더 파일까지 함께 표시"
            >
              하위 포함
            </button>
          )}

          <select
            aria-label="정렬 기준"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as BrowserSort)}
            className="h-[24px] px-1.5 text-[11px]"
          >
            <option value="name">이름순</option>
            <option value="folder">폴더순</option>
          </select>

          {kind === "image" && (
            <div role="group" aria-label="썸네일 크기" className="ui-segmented !p-0.5">
              {(
                [
                  ["sm", "소"],
                  ["md", "중"],
                  ["lg", "대"],
                ] as const
              ).map(([size, label]) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={thumbSize === size}
                  className="!min-h-[20px] !px-2 text-[10.5px]"
                  onClick={() => setThumbSize(size)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <span className="ui-divider-v" aria-hidden="true" />

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-2 text-[11px]"
            onClick={() => onRequestNewFolder(targetImportFolder)}
          >
            <SilkIcon name="folder" size={12} />
            <span>새 폴더</span>
          </button>

          <button
            type="button"
            className="win98-btn-compact win98-btn-primary !min-h-[24px] !px-2.5 text-[11px]"
            onClick={() => onRequestImport(targetImportFolder)}
          >
            <SilkIcon name="add" size={12} />
            <span>이 폴더에 가져오기</span>
          </button>

          <button
            type="button"
            className="win98-btn-compact !min-h-[24px] !px-2 text-[11px]"
            onClick={onCloseBrowser}
            title="편집기로 돌아가기 (Esc)"
          >
            편집기로 돌아가기
          </button>
        </div>
      </div>

      <div className="aw-browser-body">
        {childFolders.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold ui-muted">
              <span>폴더 · {childFolders.length}</span>
              <span className="font-normal">파일을 폴더 위로 끌어 이동할 수 있습니다</span>
            </div>
            <div className="aw-sub-grid">
              {childFolders.map((folder) => (
                <button
                  key={folder.path || "__root__"}
                  type="button"
                  className={`aw-sub-card ${dropTarget === folder.path ? "is-drop-target" : ""}`}
                  onClick={() => onSelectFolder(folder.path)}
                  {...makeDropHandlers(folder.path)}
                >
                  <SilkIcon name="folder" size={18} />
                  <span className="flex-1 min-w-0 text-left">
                    <span className="block font-semibold text-[11.5px] truncate">{folder.name}</span>
                    <span className="block text-[10px] ui-muted font-mono truncate">
                      {folder.path || "game/"}
                    </span>
                  </span>
                  <span className="ui-status-pill is-neutral tabular-nums shrink-0">{folder.totalCount}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold ui-muted">
            <span>
              {kind === "image" ? "이미지" : "오디오"} 파일 · {sortedItems.length}
              {query.trim() ? ` (검색: “${query.trim()}”)` : ""}
            </span>
          </div>

          {sortedItems.length === 0 ? (
            <div className="aw-browser-empty">
              <SilkIcon name={kind === "image" ? "picture" : "sound"} size={24} />
              <div className="font-semibold text-[12.5px]">
                {query.trim() ? "검색 조건과 일치하는 파일이 없습니다" : "이 폴더에 아직 파일이 없습니다"}
              </div>
              <p className="text-[11px] ui-muted">
                {targetImportFolder ? `game/${targetImportFolder}/` : "game/"} 폴더에 파일을 가져오거나 하위 폴더를 만드세요
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  className="win98-btn-compact win98-btn-primary !min-h-[26px] !px-3"
                  onClick={() => onRequestImport(targetImportFolder)}
                >
                  <SilkIcon name="add" size={12} />
                  <span>이 폴더에 가져오기</span>
                </button>
                <button
                  type="button"
                  className="win98-btn-compact !min-h-[26px] !px-3"
                  onClick={() => onRequestNewFolder(targetImportFolder)}
                >
                  <SilkIcon name="folder" size={12} />
                  <span>새 폴더 만들기</span>
                </button>
              </div>
            </div>
          ) : kind === "image" ? (
            <div className="aw-asset-grid">
              {sortedItems.map((item) => {
                const img = item as ImageAsset;
                const base = img.rel_path.split("/").pop() ?? img.rel_path;
                const dir = parentDirOf(img.rel_path);
                const selected = activeRelPath === img.rel_path;
                const hasDraft = draftPaths.has(img.rel_path);
                return (
                  <article
                    key={`${img.rel_path}\n${img.spec}`}
                    draggable
                    onDragStart={(e) => handleDragStart(e, img)}
                    className={`aw-asset-card ${selected ? "is-selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="aw-asset-thumb checkerboard-bg"
                      onClick={() => onOpenAsset("image", img.rel_path)}
                      title={`${img.rel_path}\n클릭해 보정 편집기 열기`}
                    >
                      <img loading="lazy" src={assetUrl(img.abs_path) ?? undefined} alt={base} />
                      {hasDraft && <span className="aw-draft-badge ui-status-pill is-info">보정</span>}
                    </button>
                    <div className="aw-asset-meta">
                      <div className="font-semibold text-[11px] truncate" title={img.rel_path}>
                        {base}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[10px] ui-muted">
                        <span className="font-mono truncate" title={img.spec}>
                          {dir ? dir.split("/").pop() : "root"} · {img.spec}
                        </span>
                      </div>
                      <div className="aw-asset-actions">
                        <button
                          type="button"
                          className="win98-btn-compact !min-h-[22px] !px-2 flex-1 text-[10.5px]"
                          onClick={() => onOpenAsset("image", img.rel_path)}
                        >
                          편집
                        </button>
                        <button
                          type="button"
                          className="win98-btn-compact !min-h-[22px] !px-2 text-[10.5px]"
                          onClick={() => onRequestMove("image", img.rel_path)}
                          title="다른 폴더로 이동"
                        >
                          이동
                        </button>
                        <button
                          type="button"
                          aria-label={`${base} 폴더 이동 메뉴`}
                          className="touch-only-action win98-btn-compact !min-h-[22px] !min-w-[24px] !px-1 text-[10.5px]"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRequestMove("image", img.rel_path);
                          }}
                        >
                          ⋯
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="aw-audio-grid">
              {sortedItems.map((item) => {
                const aud = item as AudioAsset;
                const base = aud.rel_path.split("/").pop() ?? aud.rel_path;
                const isPlaying = playingPath === aud.rel_path;
                const selected = activeRelPath === aud.rel_path;
                const hasDraft = draftPaths.has(aud.rel_path);
                return (
                  <article
                    key={aud.rel_path}
                    draggable
                    onDragStart={(e) => handleDragStart(e, aud)}
                    className={`aw-audio-card ${selected ? "is-selected" : ""}`}
                  >
                    <button
                      type="button"
                      className={`win98-btn-compact !min-h-[30px] !min-w-[30px] !px-1.5 shrink-0 ${isPlaying ? "is-active" : ""}`}
                      aria-label={isPlaying ? `${base} 정지` : `${base} 미리듣기`}
                      onClick={() => togglePlay(aud)}
                    >
                      <SilkIcon name={isPlaying ? "control_stop_blue" : "control_play_blue"} size={14} />
                    </button>
                    <button
                      type="button"
                      className="flex-1 min-w-0 text-left"
                      onClick={() => onOpenAsset("audio", aud.rel_path)}
                      title={`${aud.rel_path}\n클릭해 오디오 보정 열기`}
                    >
                      <span className="flex items-center gap-1.5">
                        <span className="font-semibold text-[11.5px] truncate">{base}</span>
                        {hasDraft && <span className="ui-status-pill is-info !py-0 !px-1.5 text-[9.5px]">보정</span>}
                      </span>
                      <span className="block font-mono text-[10px] ui-muted truncate">{aud.rel_path}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        className="win98-btn-compact !min-h-[24px] !px-2 text-[10.5px]"
                        onClick={() => onOpenAsset("audio", aud.rel_path)}
                      >
                        편집
                      </button>
                      <button
                        type="button"
                        className="win98-btn-compact !min-h-[24px] !px-2 text-[10.5px]"
                        onClick={() => onRequestMove("audio", aud.rel_path)}
                      >
                        이동
                      </button>
                      <button
                        type="button"
                        aria-label={`${base} 폴더 이동 메뉴`}
                        className="touch-only-action win98-btn-compact !min-h-[24px] !min-w-[24px] !px-1 text-[10.5px]"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestMove("audio", aud.rel_path);
                        }}
                      >
                        ⋯
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
