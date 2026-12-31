import {openMedia} from "../store/workbench";
import { useEffect, useMemo, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing, isTextInputElement } from "../lib/a11y";
import { assetUrl, isTauri, readScriptFile } from "../lib/api";
import {
  analyzeCharacterProfile,
  listCandidateImageTags,
  loadCharacterTagsMap,
  PRESET_CHAR_TAGS,
  saveCharacterTagsMap,
} from "../lib/characterProfile";
import {
  characterColorSource,
  characterNameError,
  collectDefinedNames,
  mergeFileCharacters,
} from "../lib/characterForm";
import { insertKindAtCursor } from "../lib/insertAtCursor";
import { collectLabelNames } from "../lib/insertPosition";
import { playArrival } from "../lib/motion";
import {
  buildScriptTemplate,
  buildTranslationRelPath,
  buildTranslationTemplate,
  extractOldStrings,
  sanitizeScriptRelPath,
  type ScriptTemplateId,
  type TranslationTemplateId,
} from "../lib/projectHelpers";
import { extractCharactersFromFiles } from "../lib/renpyParser";
import { resolveLabelLine } from "../lib/scriptLines";
import type { CharacterDef, ImageAsset } from "../lib/types";
import { useEditorStore, type CreateOutcome, type SidebarTab } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";
import { MenuButton } from "./ui/MenuButton";

export type DraggedAssetPayload =
  | { kind: "image"; spec: string; relPath: string; isBg: boolean }
  | { kind: "audio"; relPath: string; name: string }
  | { kind: "character"; varName: string; displayName: string };

export const RENPY_ASSET_MIME = "application/x-renpy-asset";

let lastConsumedSidebarArrivalToken = 0;

/** 목록 안의 버튼에 포커스가 있으면 Enter/Space는 그 버튼을 누르는 키다. */
const isButtonPress = (e: React.KeyboardEvent) =>
  (e.key === "Enter" || e.key === " ") && e.target instanceof HTMLButtonElement;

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
    sidebarActionRequest,
    selectedCharacterVar,
    runtimeCaps,
    sidebarArrival,
    setSidebarTab,
    setSelectedCharacterVar,
    openFile,
    createNewScript,
    importProjectAssets,
    updateCharacterDef,
    refreshProjectIndex,
    applyEdit,
    openImageLightbox,
    setStatus,
  } = useEditorStore();

  const openContextMenu = useUiOverlayStore((s) => s.openContextMenu);
  const openPalette = useUiOverlayStore((s) => s.openPalette);
  const requestFocus = useUiOverlayStore((s) => s.requestFocus);
  const focusRequest = useUiOverlayStore((s) => s.focusRequest);

  const [searches, setSearches] = useState<Record<string, string>>({});
  const query = searches[sidebarTab] ?? "";
  const setQuery = (value: string) => {
    setSearches(prev => ({ ...prev, [sidebarTab]: value }));
    setFocusedCharIdx(0);
    setFocusedImgIdx(0);
    setFocusedAudioIdx(0);
  };
  const term = query.trim().toLowerCase();
  const fileTerm = sidebarTab === "files" ? term : "";
  const [grid, setGrid] = useState(false);
  const [thumbHeight, setThumbHeight] = useState(80);
  const [audioTime, setAudioTime] = useState({ time: 0, duration: 0 });
  const [imageFilter, setImageFilter] = useState<"game" | "gui" | "all">("game");
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>({});
  const [focusedTreeId, setFocusedTreeId] = useState<string>("");
  const [focusedImgIdx, setFocusedImgIdx] = useState(0);
  const [focusedAudioIdx, setFocusedAudioIdx] = useState(0);
  const [focusedCharIdx, setFocusedCharIdx] = useState(0);
  const [playingAudio, setPlayingAudio] = useState<string | null>(null);

  // Script & translation creation form state
  const [createMode, setCreateMode] = useState<null | "script" | "translation">(null);
  const [newScriptName, setNewScriptName] = useState("chapter2.rpy");
  const [newScriptTemplate, setNewScriptTemplate] = useState<ScriptTemplateId>("label");
  const [tlLang, setTlLang] = useState("korean");
  const [tlFile, setTlFile] = useState("script.rpy");
  const [tlTemplate, setTlTemplate] = useState<TranslationTemplateId>("strings");
  const [createError, setCreateError] = useState<string | null>(null);

  // Asset import state (for browser file input target)
  const [pendingImgSubdir, setPendingImgSubdir] = useState("images");

  // Character creation & viewer state
  const [showAddChar, setShowAddChar] = useState(false);
  const [newVar, setNewVar] = useState("");
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("#ffd89b");
  const [newImgTag, setNewImgTag] = useState("");
  const [addCharError, setAddCharError] = useState<string | null>(null);
  const [charTagsMap, setCharTagsMap] = useState<Record<string, string[]>>({});
  const [charTagFilter, setCharTagFilter] = useState<string>("all");
  const [newCustomTag, setNewCustomTag] = useState("");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editColor, setEditColor] = useState("");
  const [editImageTag, setEditImageTag] = useState("");
  const [spriteViewTab, setSpriteViewTab] = useState<"used" | "all">("all");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const lastUserExpandedRef = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => () => audioRef.current?.pause(), []);
  useEffect(() => {
    if (!sidebarArrival || sidebarArrival.token <= lastConsumedSidebarArrivalToken) return;
    if (Date.now() - sidebarArrival.at > 3000) {
      lastConsumedSidebarArrivalToken = sidebarArrival.token;
      return;
    }
    const container = bodyRef.current;
    if (!container) return;
    const tone = sidebarArrival.kind === "image" ? "outline" : "default";
    let count = 0;
    for (const k of sidebarArrival.keys) {
      if (count >= 24) break;
      const fullKey = `${sidebarArrival.kind}:${k}`;
      const el = container.querySelector<HTMLElement>(`[data-arrival-key="${CSS.escape(fullKey)}"]`);
      if (el) {
        playArrival(el, tone);
        count += 1;
      }
    }
    if (count > 0) {
      lastConsumedSidebarArrivalToken = sidebarArrival.token;
    }
  }, [sidebarArrival, sidebarTab, projectIndex, expandedPaths]);
  useEffect(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingAudio(null);
    setAudioTime({ time: 0, duration: 0 });
  }, [projectIndex?.root_path]);
  const mainScripts = useMemo(
    () => (projectIndex?.scripts ?? []).filter((s) => !s.rel_path.startsWith("tl/") &&
      (s.rel_path.toLowerCase().includes(fileTerm) || s.labels.some(l => l.name.toLowerCase().includes(fileTerm)))),
    [projectIndex?.scripts, fileTerm],
  );
  const tlScripts = useMemo(
    () => (projectIndex?.scripts ?? []).filter((s) => s.rel_path.startsWith("tl/") && s.rel_path.toLowerCase().includes(fileTerm)),
    [projectIndex?.scripts, fileTerm],
  );
  const detectedTlLangs = useMemo(() => {
    const langs = new Set<string>(["korean", "english", "japanese", "chinese"]);
    for (const sc of tlScripts) {
      const m = sc.rel_path.match(/^tl\/([^/]+)\//);
      if (m) langs.add(m[1]);
    }
    return Array.from(langs);
  }, [tlScripts]);

  // Load persisted custom character tags for active project
  useEffect(() => {
    if (!projectIndex?.root_path) {
      setCharTagsMap({});
      return;
    }
    setCharTagsMap(loadCharacterTagsMap(projectIndex.root_path));
  }, [projectIndex?.root_path]);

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
    useUiOverlayStore.getState().clearFocusRequest();
  }, [focusRequest]);

  // Respond to external create/import requests from Toolbar / Command Palette
  useEffect(() => {
    if (!sidebarActionRequest) return;
    if (sidebarActionRequest.kind === "new-script") {
      setCreateMode("script");
      setCreateError(null);
      window.setTimeout(() => createInputRef.current?.focus(), 20);
    } else if (sidebarActionRequest.kind === "new-translation") {
      setCreateMode("translation");
      setCreateError(null);
      if (activeFile && !activeFile.startsWith("tl/")) setTlFile(activeFile);
      window.setTimeout(() => createInputRef.current?.focus(), 20);
    } else if (sidebarActionRequest.kind === "import-image") {
      void triggerImport("image", "images");
    } else if (sidebarActionRequest.kind === "import-audio") {
      void triggerImport("audio", "audio");
    }
    useEditorStore.getState().clearSidebarAction();
  }, [sidebarActionRequest]);

  // 색인은 저장된 파일 기준이라, 열린 파일의 정의는 편집 중인 버퍼에서 읽는다.
  const charList = useMemo<CharacterDef[]>(() => {
    const indexed = projectIndex?.characters ?? [];
    if (!projectIndex || !activeFile || activeFile.startsWith("tl/")) return indexed;
    const fromBuffer = blocks.flatMap((b) =>
      b.kind.type === "define_character"
        ? [{
            var_name: b.kind.var_name,
            display_name: b.kind.display_name,
            color: b.kind.color,
            image_tag: b.kind.image_tag,
            file: activeFile,
            line: b.start_line,
          }]
        : [],
    );
    return mergeFileCharacters(indexed, activeFile, fromBuffer);
  }, [projectIndex, activeFile, blocks]);
  const selectedChar = useMemo<CharacterDef | null>(() => {
    if (!selectedCharacterVar) return null;
    return charList.find((c) => c.var_name === selectedCharacterVar) ?? null;
  }, [charList, selectedCharacterVar]);

  // Sync character viewer drafts when selected character changes
  useEffect(() => {
    if (!selectedChar) return;
    setEditDisplayName(selectedChar.display_name);
    setEditColor(selectedChar.color ?? "");
    setEditImageTag(selectedChar.image_tag ?? "");
  }, [selectedChar?.var_name, selectedChar?.display_name, selectedChar?.color, selectedChar?.image_tag, selectedChar?.line]);

  /** 리터럴이 아닌 색(변수·식)의 원문. 색을 지정하지 않았으면 null. */
  const selectedColorExpr = useMemo(() => {
    if (!selectedChar || selectedChar.color) return null;
    const line = allScriptContents[selectedChar.file]?.split(/\r\n|\r|\n/)[selectedChar.line - 1] ?? "";
    return characterColorSource(line);
  }, [selectedChar, allScriptContents]);

  const candidateImageTags = useMemo(
    () => listCandidateImageTags(projectIndex?.images ?? []),
    [projectIndex?.images],
  );

  const selectedProfile = useMemo(() => {
    if (!selectedChar) return null;
    return analyzeCharacterProfile(selectedChar, allScriptContents, projectIndex?.images ?? []);
  }, [selectedChar, allScriptContents, projectIndex?.images]);

  const allProfiles = useMemo(() => {
    const map: Record<string, ReturnType<typeof analyzeCharacterProfile>> = {};
    for (const ch of charList) {
      map[ch.var_name] = analyzeCharacterProfile(ch, allScriptContents, projectIndex?.images ?? []);
    }
    return map;
  }, [charList, allScriptContents, projectIndex?.images]);

  const allCustomTags = useMemo(() => {
    const s = new Set<string>();
    for (const tags of Object.values(charTagsMap)) {
      for (const t of tags) s.add(t);
    }
    return Array.from(s).sort();
  }, [charTagsMap]);

  useEffect(() => {
    if (charTagFilter !== "all" && !allCustomTags.includes(charTagFilter)) setCharTagFilter("all");
  }, [allCustomTags, charTagFilter]);

  const filteredChars = useMemo(() => {
    return charList.filter(ch => (charTagFilter === "all" || (charTagsMap[ch.var_name] ?? []).includes(charTagFilter))
      && `${ch.display_name} ${ch.var_name}`.toLowerCase().includes(term));
  }, [charList, charTagFilter, charTagsMap, term]);

  const openLabel = (relPath: string, name: string, line: number) =>
    void openFile(
      relPath,
      relPath === activeFile ? resolveLabelLine(blocks, name, line) : line,
      false,
      { arrival: true },
    );

  const triggerImport = async (kind: "image" | "audio", targetSubdir: string) => {
    if (isTauri() && runtimeCaps.can_pick_directory) {
      await importProjectAssets(kind, targetSubdir);
      return;
    }
    if (kind === "image") {
      setPendingImgSubdir(targetSubdir);
      imgInputRef.current?.click();
    } else {
      audioInputRef.current?.click();
    }
  };

  const handleCreateScriptSubmit = async () => {
    setCreateError(null);
    const res = sanitizeScriptRelPath(newScriptName);
    if (!res.ok) {
      setCreateError(res.error);
      return;
    }
    const labels = collectLabelNames(
      Object.fromEntries(Object.entries(allScriptContents).filter(([path]) => !path.startsWith("tl/"))),
    );
    for (const sc of projectIndex?.scripts ?? []) for (const l of sc.labels) labels.add(l.name);
    const content = buildScriptTemplate(res.relPath, newScriptTemplate, labels);
    const outcome: CreateOutcome = {};
    const ok = await createNewScript(res.relPath, content, outcome);
    if (ok || outcome.status === "created") {
      setCreateMode(null);
      setNewScriptName("chapter2.rpy");
      setExpandedPaths((prev) => ({ ...prev, [res.relPath]: true }));
      requestFocus("code");
    } else if (outcome.status === "failed") {
      setCreateError(outcome.error ?? "생성 실패");
    }
  };

  const handleCreateTranslationSubmit = async () => {
    setCreateError(null);
    const res = buildTranslationRelPath(tlLang, tlFile);
    if (!res.ok) {
      setCreateError(res.error);
      return;
    }
    const srcName = tlFile.trim().replace(/^tl\/[^/]+\//i, "");
    const srcContent = allScriptContents[srcName] ?? "";
    const langDir = `tl/${tlLang.trim().toLowerCase()}/`;
    // 번역 파일은 미리 읽어 두지 않으므로 여기서 읽는다.
    const root = projectIndex?.root_path ?? "";
    const tlFiles = (projectIndex?.scripts ?? []).filter((s) => s.rel_path.toLowerCase().startsWith(langDir));
    const texts = await Promise.all(
      tlFiles.map((s) => allScriptContents[s.rel_path] ?? readScriptFile(root, s.rel_path).then((f) => f.content, () => "")),
    );
    if (useEditorStore.getState().projectIndex?.root_path !== root) return;
    const existingOld = texts.flatMap((text) => extractOldStrings(text));
    const content = buildTranslationTemplate(tlLang, srcName, srcContent, tlTemplate, existingOld);
    const outcome: CreateOutcome = {};
    const ok = await createNewScript(res.relPath, content, outcome);
    if (ok || outcome.status === "created") {
      setCreateMode(null);
      setExpandedPaths((prev) => ({ ...prev, __tl__: true }));
      requestFocus("code");
    } else if (outcome.status === "failed") {
      setCreateError(outcome.error ?? "생성 실패");
    }
  };

  const updateCharCustomTags = (varName: string, nextTags: string[]) => {
    const clean = Array.from(new Set(nextTags.map((t) => t.trim()).filter(Boolean)));
    const nextMap = { ...charTagsMap };
    if (clean.length === 0) delete nextMap[varName];
    else nextMap[varName] = clean;
    setCharTagsMap(nextMap);
    if (projectIndex?.root_path) {
      saveCharacterTagsMap(projectIndex.root_path, nextMap);
    }
  };

  const handleAddCustomTag = (varName: string, raw: string) => {
    const tag = raw.trim().replace(/^#/, "");
    if (!tag) return;
    const cur = charTagsMap[varName] ?? [];
    updateCharCustomTags(varName, [...cur, tag]);
    setNewCustomTag("");
    setStatus(`캐릭터 태그 추가됨: #${tag}`);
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
    setAudioTime({ time: 0, duration: 0 });
    audio.ontimeupdate = () => {
      if (audioRef.current === audio && Number.isFinite(audio.duration)) {
        setAudioTime({ time: audio.currentTime, duration: audio.duration });
      }
    };
    audio.onended = () => {
      if (audioRef.current === audio) setPlayingAudio(null);
    };
    audio.play().catch(() => {
      if (audioRef.current === audio) setPlayingAudio(null);
    });
    audioRef.current = audio;
    setPlayingAudio(relPath);
  };

  const handleAddCharacter = async () => {
    const varName = newVar.trim();
    const names = collectDefinedNames(allScriptContents);
    for (const ch of charList) names.add(ch.var_name);
    const problem = !activeFile || activeFile.startsWith("tl/")
      ? "정의를 넣을 스크립트 파일을 먼저 여세요 (번역 파일 제외)."
      : (characterNameError(varName, names) ?? (newName.trim() ? null : "표시 이름을 입력하세요."));
    setAddCharError(problem);
    if (problem) return;
    const ok = await applyEdit(
      {
        op: "insert_kind_after",
        after_line: 0,
        indent: 0,
        kind: {
          type: "define_character",
          var_name: varName,
          display_name: newName.trim(),
          color: newColor.trim() || null,
          image_tag: newImgTag.trim() || null,
        },
      },
      1,
    );
    if (!ok) {
      setAddCharError("정의를 삽입하지 못했습니다. 상태 표시줄을 확인하세요.");
      return;
    }
    // 저장 전에도 다른 화면이 새 캐릭터를 알 수 있게 색인에 버퍼의 정의를 합친다.
    useEditorStore.setState((s) =>
      s.projectIndex && s.activeFile
        ? {
            projectIndex: {
              ...s.projectIndex,
              characters: mergeFileCharacters(
                s.projectIndex.characters,
                s.activeFile,
                extractCharactersFromFiles({ [s.activeFile]: s.content }),
              ),
            },
          }
        : {},
    );
    setShowAddChar(false);
    setNewVar("");
    setNewName("");
    setNewImgTag("");
  };

  const isExpanded = (key: string, defaultOpen = false): boolean =>
    expandedPaths[fileTerm ? `search:${key}` : key] ?? (Boolean(fileTerm) || defaultOpen);

  const toggleExpanded = (key: string, defaultOpen = false) => {
    const currentlyOpen = isExpanded(key, defaultOpen);
    lastUserExpandedRef.current = !currentlyOpen ? { key, at: Date.now() } : null;
    setExpandedPaths((prev) => ({ ...prev, [fileTerm ? `search:${key}` : key]: !currentlyOpen }));
  };

  const isRecentUserToggle = (key: string): boolean => {
    if (fileTerm) return false;
    const rec = lastUserExpandedRef.current;
    return Boolean(rec && rec.key === key && Date.now() - rec.at < 250);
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

  const openFilesEmptyContextMenu = (x: number, y: number) => {
    openContextMenu({
      x,
      y,
      label: "스크립트 탐색기 메뉴",
      items: [
        {
          id: "files-new-script",
          label: "새 스크립트 생성 (.rpy)",
          icon: "note_add",
          onSelect: () => {
            setCreateMode("script");
            setCreateError(null);
            window.setTimeout(() => createInputRef.current?.focus(), 20);
          },
        },
        {
          id: "files-new-tl",
          label: "새 번역 파일 생성 (tl/)",
          icon: "translate",
          onSelect: () => {
            setCreateMode("translation");
            setCreateError(null);
            if (activeFile && !activeFile.startsWith("tl/")) setTlFile(activeFile);
            window.setTimeout(() => createInputRef.current?.focus(), 20);
          },
        },
        { type: "separator" },
        {
          id: "files-quick-open",
          label: "빠른 파일 · 라벨 이동",
          shortcut: "Ctrl+P",
          icon: "find",
          onSelect: () => openPalette("files"),
        },
        {
          id: "files-refresh",
          label: "프로젝트 새로고침",
          icon: "arrow_refresh",
          onSelect: () => void refreshProjectIndex(),
        },
      ],
    });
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
      } else if (
        node.kind === "script" &&
        node.hasChildren &&
        node.relPath &&
        isExpanded(node.relPath, node.relPath === activeFile)
      ) {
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
        openLabel(node.relPath, node.label, node.line);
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
          {
            id: "tl-new-file",
            label: "새 번역 파일 생성...",
            icon: "translate",
            onSelect: () => {
              setCreateMode("translation");
              setCreateError(null);
              window.setTimeout(() => createInputRef.current?.focus(), 20);
            },
          },
        ],
      });
      return;
    }
    const isTlFile = Boolean(node.relPath?.startsWith("tl/"));
    openContextMenu({
      x,
      y,
      label: `${node.label} 메뉴`,
      triggerEl,
      items: [
        {
          id: "open-item",
          label: node.kind === "label" ? `라벨로 이동 (L${node.line})` : isTlFile ? "번역 파일 열기" : "파일 열기",
          shortcut: "Enter",
          icon: node.kind === "label" ? "flag_purple" : "page_white_code",
          onSelect: () => {
            if (node.relPath) {
              if (node.kind === "label" && node.line) openLabel(node.relPath, node.label, node.line);
              else void openFile(node.relPath);
            }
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
              ...(isTlFile
                ? []
                : [
                    {
                      id: "create-tl-for-file",
                      label: "이 파일의 번역 파일 만들기...",
                      icon: "translate" as const,
                      onSelect: () => {
                        if (node.relPath) setTlFile(node.relPath);
                        setCreateMode("translation");
                        setCreateError(null);
                        window.setTimeout(() => createInputRef.current?.focus(), 20);
                      },
                    },
                  ]),
            ]),
        { type: "separator" },
        {
          id: "tree-new-script",
          label: "새 스크립트 생성...",
          icon: "note_add",
          onSelect: () => {
            setCreateMode("script");
            setCreateError(null);
            window.setTimeout(() => createInputRef.current?.focus(), 20);
          },
        },
        {
          id: "tree-new-tl",
          label: "새 번역 파일 생성...",
          icon: "translate",
          onSelect: () => {
            setCreateMode("translation");
            setCreateError(null);
            window.setTimeout(() => createInputRef.current?.focus(), 20);
          },
        },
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
          label: "크게 보기",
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
            void insertKindAtCursor({ type: "scene", image_spec: img.spec, transition: "fade" }),
        },
        ...(["left", "center", "right"] as const).map((pos) => ({
          id: `img-show-${pos}`,
          label: `show (${pos === "left" ? "좌" : pos === "center" ? "중" : "우"}) 삽입`,
          icon: "user" as const,
          onSelect: () =>
            void insertKindAtCursor({ type: "show", image_spec: img.spec, position: pos, transition: "dissolve" }),
        })),
        { type: "separator" },
        {
          id: "img-import-more",
          label: "이미지 추가 (images/)",
          icon: "add_photo",
          onSelect: () => void triggerImport("image", "images"),
        },
      ],
    });
  };

  const renderImageCard = (img: ImageAsset, idx: number) => {
    const url = assetUrl(img.abs_path, projectIndex?.game_path);
    const isBg = img.tag === "bg";
    const isFocused = idx === focusedImgIdx;
    return (
      <div
        key={`${img.rel_path}\n${img.spec}`}
        role="option"
        aria-selected={isFocused}
        aria-label={`${img.spec} (${isBg ? "배경" : "스프라이트"})`}
        tabIndex={isFocused ? 0 : -1}
        data-img-idx={idx}
        data-arrival-key={`image:${img.rel_path}`}
        data-pane-focus={isFocused ? "" : undefined}
        draggable
        onFocus={() => setFocusedImgIdx(idx)}
        onDragStart={(e) => setDragPayload(e, { kind: "image", spec: img.spec, relPath: img.rel_path, isBg })}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setFocusedImgIdx(idx);
          openImageContextMenu(img, e.clientX, e.clientY, e.currentTarget);
        }}
        className="win98-raised p-1 space-y-1 cursor-grab active:cursor-grabbing ui-focus-inset"
        title="클릭: 크게 보기 · 코드로 드래그: 삽입 추천 · 우클릭: 메뉴"
      >
        <button
          type="button"
          tabIndex={-1}
          style={{ height: thumbHeight }}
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

        <div className="flex gap-1 items-center">
          <span className="flex-1 text-[10.5px] font-bold font-mono text-[var(--ui-accent)] truncate" title={img.spec}>{img.spec}</span>
          <button type="button" className="win98-btn-compact !px-1" onClick={() => void openMedia("image",img.rel_path)}>편집</button>
        </div>

        <div className="flex gap-1">
          <button
            type="button"
            tabIndex={-1}
            className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px]"
            onClick={() =>
              void insertKindAtCursor({ type: "scene", image_spec: img.spec, transition: "fade" })
            }
          >
            scene
          </button>
          {(["left", "center", "right"] as const).map((pos) => (
            <button
              key={pos}
              title={`캐릭터 배치 · ${pos}`}
              type="button"
              tabIndex={-1}
              className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px]"
              onClick={() =>
                void insertKindAtCursor({ type: "show", image_spec: img.spec, position: pos, transition: "dissolve" })
              }
            >
              {pos === "left" ? "좌" : pos === "center" ? "중" : "우"}
            </button>
          ))}
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${img.spec} 메뉴 열기`}
            title="이미지 메뉴 (확대 · 삽입 · 복사)"
            className="win98-btn-compact !min-h-[18px] !py-0 !px-1 text-[9.5px] font-bold touch-only-action"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              openImageContextMenu(img, rect.left, rect.bottom, e.currentTarget);
            }}
          >
            ⋯
          </button>
        </div>
      </div>
    );
  };

  const audioList = (projectIndex?.audio ?? []).filter(a => a.rel_path.toLowerCase().includes(term));

  const showingCharDetail = sidebarTab === "characters" && Boolean(selectedChar);

  const onSidebarKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e) || isTextInputElement(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const keyMap: Record<string, SidebarTab> = { "1": "files", "2": "images", "3": "audio", "4": "characters" };
    if (keyMap[e.key]) {
      e.preventDefault();
      const targetTab = keyMap[e.key];
      setSidebarTab(targetTab);
      window.setTimeout(() => tabRefs.current[targetTab]?.focus(), 0);
    } else if (e.key === "/" && !showingCharDetail) {
      e.preventDefault();
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  };

  const onPanelContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isTextInputElement(e.target)) return;
    e.preventDefault();
    if (sidebarTab === "files") {
      openFilesEmptyContextMenu(e.clientX, e.clientY);
    } else if (sidebarTab === "images") {
      openContextMenu({
        x: e.clientX,
        y: e.clientY,
        label: "이미지 탐색기 메뉴",
        items: [
          { id: "imgs-add", label: "이미지 추가 (images/)", icon: "add_photo", onSelect: () => void triggerImport("image", "images") },
          { id: "imgs-add-bg", label: "배경 이미지 추가 (images/bg/)", icon: "image", onSelect: () => void triggerImport("image", "images/bg") },
          { id: "imgs-add-gui", label: "GUI 이미지 추가 (gui/)", icon: "folder_palette", onSelect: () => void triggerImport("image", "gui") },
          { type: "separator" },
          { id: "imgs-search", label: "태그 검색창 포커스", shortcut: "/", icon: "magnifier", onSelect: () => searchInputRef.current?.focus() },
          {
            id: "imgs-filter-cycle",
            label: `분류 전환 (현재: ${imageFilter === "game" ? "게임" : imageFilter === "gui" ? "GUI" : "전체"})`,
            icon: "images",
            onSelect: () => setImageFilter((f) => (f === "game" ? "gui" : f === "gui" ? "all" : "game")),
          },
          { id: "imgs-refresh", label: "프로젝트 새로고침", icon: "arrow_refresh", onSelect: () => void refreshProjectIndex() },
        ],
      });
    } else if (sidebarTab === "audio") {
      openContextMenu({
        x: e.clientX,
        y: e.clientY,
        label: "오디오 탐색기 메뉴",
        items: [
          { id: "aud-add", label: "오디오 파일 추가 (audio/)", icon: "audio_add", onSelect: () => void triggerImport("audio", "audio") },
          ...(playingAudio
            ? [
                {
                  id: "aud-stop",
                  label: "미리듣기 정지",
                  icon: "control_stop_blue" as const,
                  onSelect: () => {
                    audioRef.current?.pause();
                    setPlayingAudio(null);
                  },
                },
              ]
            : []),
          { type: "separator" },
          { id: "aud-refresh", label: "프로젝트 새로고침", icon: "arrow_refresh", onSelect: () => void refreshProjectIndex() },
        ],
      });
    } else {
      openContextMenu({
        x: e.clientX,
        y: e.clientY,
        label: "캐릭터 탐색기 메뉴",
        items: [
          {
            id: "chr-add",
            label: "새 캐릭터 정의 추가",
            icon: "add",
            onSelect: () => {
              setSelectedCharacterVar(null);
              setShowAddChar(true);
            },
          },
          ...(selectedChar
            ? [
                {
                  id: "chr-back",
                  label: "캐릭터 목록으로 돌아가기",
                  icon: "arrow_left" as const,
                  onSelect: () => setSelectedCharacterVar(null),
                },
              ]
            : []),
          { type: "separator" },
          { id: "chr-refresh", label: "프로젝트 새로고침", icon: "arrow_refresh", onSelect: () => void refreshProjectIndex() },
        ],
      });
    }
  };

  const tlPreviewPath = useMemo(() => {
    const res = buildTranslationRelPath(tlLang, tlFile);
    return res.ok ? res.relPath : "";
  }, [tlLang, tlFile]);

  const imgImportMenuItems = [
    { id: "imp-img-default", label: "images/ 폴더에 추가...", icon: "add_photo" as const, onSelect: () => void triggerImport("image", "images") },
    { id: "imp-img-bg", label: "images/bg/ (배경)에 추가...", icon: "image" as const, onSelect: () => void triggerImport("image", "images/bg") },
    { id: "imp-img-gui", label: "gui/ 폴더에 추가...", icon: "folder_palette" as const, onSelect: () => void triggerImport("image", "gui") },
  ];

  const openSpriteContextMenu = (img: ImageAsset, firstOcc: { file: string; line: number } | undefined, x: number, y: number) => {
    openContextMenu({
      x,
      y,
      label: `${img.spec} 스프라이트 메뉴`,
      items: [
        { id: "csp-zoom", label: "크게 보기", icon: "magnifier_zoom_in", onSelect: () => openImageLightbox(img) },
        {
          id: "csp-show",
          label: "show (중앙) 삽입",
          icon: "user",
          onSelect: () =>
            void insertKindAtCursor({ type: "show", image_spec: img.spec, position: "center", transition: "dissolve" }),
        },
        ...(firstOcc
          ? [
              {
                id: "csp-jump",
                label: `사용 위치 이동 (${firstOcc.file}:L${firstOcc.line})`,
                icon: "bullet_go" as const,
                onSelect: () => {
                  void openFile(firstOcc.file, firstOcc.line);
                  requestFocus("code");
                },
              },
            ]
          : []),
        {
          id: "csp-copy",
          label: "태그 복사",
          icon: "page_copy",
          onSelect: () => {
            void navigator.clipboard?.writeText(img.spec).catch(() => {});
            setStatus(`복사됨: ${img.spec}`);
          },
        },
      ],
    });
  };

  return (
    <div
      onKeyDown={onSidebarKeyDown}
      className="w-full h-full min-h-0 min-w-0 bg-[var(--ui-surface)] flex flex-col p-1 gap-1 overflow-hidden"
    >

      {/* Hidden browser file inputs for non-Tauri preview uploads */}
      <input
        ref={imgInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = "";
          if (files.length > 0) void importProjectAssets("image", pendingImgSubdir, files);
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        multiple
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = "";
          if (files.length > 0) void importProjectAssets("audio", "audio", files);
        }}
      />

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
        onContextMenu={onPanelContextMenu}
        className="flex-1 min-h-0 overflow-y-auto win98-inset p-1.5 space-y-1.5"
      >
        {!showingCharDetail && (
          <>
            <div className="flex items-center gap-1">
              <SilkIcon name="magnifier" size={14} />
              <input ref={searchInputRef} type="search" aria-label="탐색기 검색" value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => {
                  if (isImeComposing(e)) return;
                  if (e.key === "Escape") { e.stopPropagation(); setQuery(""); }
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    bodyRef.current?.querySelector<HTMLElement>('[role=treeitem],[role=option]')?.focus();
                  }
                }}
                placeholder={sidebarTab === "files" ? "파일·라벨 검색" : sidebarTab === "images" ? "태그 검색" : "이름 검색"}
                className="flex-1 min-w-0 h-6 px-1.5" />
            </div>
            {((sidebarTab === "files" && !mainScripts.length && !tlScripts.length) ||
              (sidebarTab === "audio" && !audioList.length) || (sidebarTab === "characters" && !filteredChars.length)) &&
              <p className="ui-muted p-1">{term ? "검색 결과가 없습니다." : "항목이 없습니다."}</p>}
          </>
        )}

        {sidebarTab === "files" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1 border-b border-[var(--ui-border)] pb-1">
              <span className="text-[10px] font-bold text-[var(--ui-accent)] inline-flex items-center gap-1 min-w-0 truncate">
                <SilkIcon name="folder" size={12} />
                <span className="truncate">game/ ({mainScripts.length})</span>
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  title="새 스크립트 파일 생성 (.rpy)"
                  aria-label="새 스크립트 생성"
                  aria-expanded={createMode === "script"}
                  onClick={() => {
                    setCreateMode((m) => (m === "script" ? null : "script"));
                    setCreateError(null);
                    window.setTimeout(() => createInputRef.current?.focus(), 20);
                  }}
                  className={`win98-btn-compact !min-h-[19px] !py-0 !px-1 text-[9.5px] ${
                    createMode === "script" ? "is-active" : ""
                  }`}
                >
                  <SilkIcon name="note_add" size={11} />
                  <span>스크립트</span>
                </button>
                <button
                  type="button"
                  title="새 번역 파일 생성 (tl/<언어>/)"
                  aria-label="새 번역 파일 생성"
                  aria-expanded={createMode === "translation"}
                  onClick={() => {
                    if (activeFile && !activeFile.startsWith("tl/")) setTlFile(activeFile);
                    setCreateMode((m) => (m === "translation" ? null : "translation"));
                    setCreateError(null);
                    window.setTimeout(() => createInputRef.current?.focus(), 20);
                  }}
                  className={`win98-btn-compact !min-h-[19px] !py-0 !px-1 text-[9.5px] ${
                    createMode === "translation" ? "is-active" : ""
                  }`}
                >
                  <SilkIcon name="translate" size={11} />
                  <span>번역</span>
                </button>
              </div>
            </div>

            {createMode === "script" && (
              <div
                className="win98-raised p-1.5 space-y-1.5 text-[10.5px]"
                onKeyDown={(e) => {
                  if (isImeComposing(e)) return;
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setCreateMode(null);
                    setCreateError(null);
                  } else if (e.key === "Enter" && !isButtonPress(e)) {
                    e.preventDefault();
                    void handleCreateScriptSubmit();
                  }
                }}
              >
                <div className="font-bold text-[var(--ui-accent)] flex items-center gap-1">
                  <SilkIcon name="note_add" size={12} /> 새 스크립트 파일
                </div>
                <input
                  ref={createInputRef}
                  type="text"
                  value={newScriptName}
                  onChange={(e) => {
                    setNewScriptName(e.target.value);
                    setCreateError(null);
                  }}
                  placeholder="예: chapter2.rpy"
                  aria-label="새 스크립트 파일명"
                  className="w-full h-[22px] px-1.5 font-mono text-[10.5px]"
                />
                <select
                  aria-label="스크립트 템플릿"
                  value={newScriptTemplate}
                  onChange={(e) => setNewScriptTemplate(e.target.value as ScriptTemplateId)}
                  className="w-full h-[22px] px-1 text-[10.5px]"
                >
                  <option value="label">빈 라벨 템플릿</option>
                  <option value="characters">캐릭터 정의 파일</option>
                  <option value="empty">빈 파일</option>
                </select>
                {createError && <div className="text-[10px] text-[var(--ui-danger)]">{createError}</div>}
                <div className="flex gap-1">
                  <button type="button" className="win98-btn-compact win98-btn-primary flex-1 !min-h-[20px]" onClick={() => void handleCreateScriptSubmit()}>
                    생성
                  </button>
                  <button type="button" className="win98-btn-compact !min-h-[20px]" onClick={() => { setCreateMode(null); setCreateError(null); }}>
                    취소
                  </button>
                </div>
              </div>
            )}

            {createMode === "translation" && (
              <div
                className="win98-raised p-1.5 space-y-1.5 text-[10.5px]"
                onKeyDown={(e) => {
                  if (isImeComposing(e)) return;
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setCreateMode(null);
                    setCreateError(null);
                  } else if (e.key === "Enter" && !isButtonPress(e)) {
                    e.preventDefault();
                    void handleCreateTranslationSubmit();
                  }
                }}
              >
                <div className="font-bold text-[var(--ui-accent)] flex items-center gap-1">
                  <SilkIcon name="translate" size={12} /> 새 번역 파일 (tl/)
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <input
                    ref={createInputRef}
                    type="text"
                    list="tl-lang-options"
                    value={tlLang}
                    onChange={(e) => {
                      setTlLang(e.target.value);
                      setCreateError(null);
                    }}
                    placeholder="언어 (korean)"
                    aria-label="번역 언어 코드"
                    className="h-[22px] px-1 font-mono text-[10px]"
                  />
                  <datalist id="tl-lang-options">
                    {detectedTlLangs.map((l) => <option key={l} value={l} />)}
                  </datalist>
                  <input
                    type="text"
                    list="tl-file-options"
                    value={tlFile}
                    onChange={(e) => {
                      setTlFile(e.target.value);
                      setCreateError(null);
                    }}
                    placeholder="파일명 (script.rpy)"
                    aria-label="대상 스크립트 파일"
                    className="h-[22px] px-1 font-mono text-[10px]"
                  />
                  <datalist id="tl-file-options">
                    {mainScripts.map((s) => <option key={s.rel_path} value={s.rel_path} />)}
                    <option value="common.rpy" />
                  </datalist>
                </div>
                <select
                  aria-label="번역 템플릿"
                  value={tlTemplate}
                  onChange={(e) => setTlTemplate(e.target.value as TranslationTemplateId)}
                  className="w-full h-[22px] px-1 text-[10.5px]"
                >
                  <option value="strings">문자열 번역 (_() 자동 추출)</option>
                  <option value="dialogue">대사 번역 안내 (주석만)</option>
                  <option value="empty">빈 번역 파일</option>
                </select>
                {tlPreviewPath && (
                  <div className="text-[9.5px] font-mono ui-muted truncate">경로: {tlPreviewPath}</div>
                )}
                {createError && <div className="text-[10px] text-[var(--ui-danger)]">{createError}</div>}
                <div className="flex gap-1">
                  <button type="button" className="win98-btn-compact win98-btn-primary flex-1 !min-h-[20px]" onClick={() => void handleCreateTranslationSubmit()}>
                    번역 파일 생성
                  </button>
                  <button type="button" className="win98-btn-compact !min-h-[20px]" onClick={() => { setCreateMode(null); setCreateError(null); }}>
                    취소
                  </button>
                </div>
              </div>
            )}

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
                      data-arrival-key={fileId}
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
                        e.stopPropagation();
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
                          <span
                            className="ui-tree-chevron"
                            data-expanded={expanded ? "1" : "0"}
                            data-user-toggle={isRecentUserToggle(script.rel_path) ? "1" : undefined}
                          >
                            ▸
                          </span>
                        </button>
                      ) : (
                        <span className="w-3.5 shrink-0" />
                      )}
                      <SilkIcon name="page_white_code" size={12} />
                      <span title={script.rel_path} className="truncate flex-1 min-w-0">{script.rel_path}</span>
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={`${script.rel_path} 메뉴`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const r = e.currentTarget.getBoundingClientRect();
                          setFocusedTreeId(fileId);
                          openTreeContextMenu(fileNode, r.left, r.bottom + 4, e.currentTarget);
                        }}
                        className="touch-only-action win98-btn-compact !min-h-[20px] !min-w-[20px] !px-1 text-[10px] shrink-0"
                      >
                        ⋯
                      </button>
                    </div>

                    {hasLabels && expanded && (
                      <div
                        role="group"
                        className={`pl-4 space-y-0.5 border-l border-dotted border-[var(--ui-border-strong)] ml-2.5 mt-0.5 ${
                          isRecentUserToggle(script.rel_path) ? "ui-tree-children" : ""
                        }`}
                      >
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
                              aria-selected={isOpenFile && cursorLine >= lbl.line && !script.labels.some(l => l.line > lbl.line && l.line <= cursorLine)}
                              tabIndex={effectiveFocusedTreeId === lblId ? 0 : -1}
                              onFocus={() => setFocusedTreeId(lblId)}
                              onClick={() => {
                                setFocusedTreeId(lblId);
                                openLabel(script.rel_path, lbl.name, lbl.line);
                              }}
                              onDoubleClick={() => {
                                openLabel(script.rel_path, lbl.name, lbl.line);
                                requestFocus("code");
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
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
                      e.stopPropagation();
                      openTreeContextMenu(
                        { id: "folder:__tl__", label: "tl/", parentId: null, kind: "tl-folder", hasChildren: true },
                        e.clientX,
                        e.clientY,
                        e.currentTarget,
                      );
                    }}
                    className="w-full text-left px-1 py-1 text-[11px] text-[var(--ui-text-muted)] ui-row-hover flex items-center gap-1 rounded-sm cursor-pointer ui-focus-inset"
                  >
                    <span className="w-3.5 text-center text-[10px]">
                      <span
                        className="ui-tree-chevron"
                        data-expanded={isExpanded("__tl__", false) ? "1" : "0"}
                        data-user-toggle={isRecentUserToggle("__tl__") ? "1" : undefined}
                      >
                        ▸
                      </span>
                    </span>
                    <SilkIcon name="folder_go" size={12} />
                    <span>번역 파일 tl/ ({tlScripts.length})</span>
                  </div>
                  {isExpanded("__tl__", false) && (
                    <div
                      role="group"
                      className={`pl-4 space-y-0.5 mt-0.5 ${isRecentUserToggle("__tl__") ? "ui-tree-children" : ""}`}
                    >
                      {tlScripts.map((sc) => {
                        const tlId = `file:${sc.rel_path}`;
                        const tlNode: FlatTreeNode = {
                          id: tlId,
                          label: sc.rel_path,
                          parentId: "folder:__tl__",
                          kind: "script",
                          relPath: sc.rel_path,
                          hasChildren: false,
                        };
                        return (
                          <div
                            key={tlId}
                            role="treeitem"
                            data-tree-id={tlId}
                            data-arrival-key={tlId}
                            aria-selected={sc.rel_path === activeFile}
                            tabIndex={effectiveFocusedTreeId === tlId ? 0 : -1}
                            onFocus={() => setFocusedTreeId(tlId)}
                            onClick={() => void openFile(sc.rel_path)}
                            onDoubleClick={() => {
                              void openFile(sc.rel_path);
                              requestFocus("code");
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setFocusedTreeId(tlId);
                              openTreeContextMenu(tlNode, e.clientX, e.clientY, e.currentTarget);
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

        {/* 2. IMAGES TAB */}
        {sidebarTab === "images" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1 border-b border-[var(--ui-border)] pb-1">
              <span className="text-[10px] font-bold text-[var(--ui-accent)] truncate">
                이미지 ({gameImgCount + guiImgCount})
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void triggerImport("image", "images")}
                  title="images/ 폴더에 이미지 추가"
                  className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 text-[9.5px]"
                >
                  <SilkIcon name="add_photo" size={11} />
                  <span>추가</span>
                </button>
                <MenuButton
                  ariaLabel="이미지 추가 위치 선택"
                  title="추가 대상 폴더 선택 (images / images/bg / gui)"
                  align="right"
                  items={imgImportMenuItems}
                  className="win98-btn-compact !min-h-[19px] !py-0 !px-1"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button type="button" className="win98-btn-compact" aria-pressed={grid} onClick={() => setGrid(!grid)}>{grid ? "목록" : "격자"}</button>
              <input aria-label="썸네일 높이" title="썸네일 높이" type="range" min={48} max={180} step={4}
                className="min-w-0 flex-1" value={thumbHeight} onChange={e => setThumbHeight(Number(e.target.value))} />
            </div>
            <p className="ui-muted text-[10px]">클릭해 확대 · 코드로 끌어 삽입</p>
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
                if (isImeComposing(e) || isButtonPress(e) || filteredImages.length === 0) return;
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
              className={grid ? "asset-grid" : "space-y-1.5"}
            >
              {filteredImages.map((img, idx) => renderImageCard(img, idx))}
              {filteredImages.length === 0 && (
                <div className="text-center text-[11px] ui-muted py-6">일치하는 이미지가 없습니다.</div>
              )}
            </div>
          </div>
        )}

        {/* 3. AUDIO TAB */}
        {sidebarTab === "audio" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1 border-b border-[var(--ui-border)] pb-1">
              <span className="text-[10px] font-bold text-[var(--ui-accent)] truncate">
                오디오 ({audioList.length})
              </span>
              <button
                type="button"
                onClick={() => void triggerImport("audio", "audio")}
                title="audio/ 폴더에 오디오 파일 추가 (.ogg/.opus/.mp3/.wav)"
                className="win98-btn-compact !min-h-[19px] !py-0 !px-1.5 text-[9.5px] shrink-0"
              >
                <SilkIcon name="audio_add" size={11} />
                <span>추가</span>
              </button>
            </div>
            <div
              role="listbox"
              aria-label="오디오 에셋 목록"
              onKeyDown={(e) => {
                if (isImeComposing(e) || isButtonPress(e) || audioList.length === 0) return;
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
                          void insertKindAtCursor({ type: "audio", action: "play", channel: "music", file: a.rel_path, fadein: "1.0", fadeout: null, loop_audio: null }),
                      },
                      {
                        id: "audio-sfx",
                        label: "효과음으로 삽입 (sound)",
                        icon: "sound",
                        onSelect: () =>
                          void insertKindAtCursor({ type: "audio", action: "play", channel: "sound", file: a.rel_path, fadein: null, fadeout: null, loop_audio: null }),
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
                    data-playing={isPlaying}
                    data-audio-idx={idx}
                    data-arrival-key={`audio:${a.rel_path}`}
                    data-pane-focus={isFocused ? "" : undefined}
                    draggable
                    onFocus={() => setFocusedAudioIdx(idx)}
                    onDragStart={(e) => setDragPayload(e, { kind: "audio", relPath: a.rel_path, name: a.name })}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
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
                              void insertKindAtCursor({ type: "audio", action: "play", channel: "music", file: a.rel_path, fadein: "1.0", fadeout: null, loop_audio: null }),
                          },
                          {
                            id: "audio-sfx",
                            label: "효과음으로 삽입 (sound)",
                            icon: "sound",
                            onSelect: () =>
                              void insertKindAtCursor({ type: "audio", action: "play", channel: "sound", file: a.rel_path, fadein: null, fadeout: null, loop_audio: null }),
                          },
                          { type: "separator" },
                          {
                            id: "audio-add-more",
                            label: "오디오 파일 추가 (audio/)",
                            icon: "audio_add",
                            onSelect: () => void triggerImport("audio", "audio"),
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
                      <button type="button" className="win98-btn-compact ml-auto shrink-0 !px-1" onClick={() => {
                        audioRef.current?.pause();
                        setPlayingAudio(null);
                        void openMedia("audio",a.rel_path);
                      }}>편집</button>
                    </div>
                    {isPlaying && <div className="flex items-center gap-1">
                      <progress className="min-w-0 flex-1" max={audioTime.duration || 1} value={audioTime.time} />
                      <span>{Math.floor(audioTime.time)} / {Math.ceil(audioTime.duration)}초</span>
                    </div>}
                    <div className="flex gap-1">
                      <button
                        type="button"
                        tabIndex={-1}
                        className="win98-btn-compact flex-1 !min-h-[18px] text-[9.5px]"
                        onClick={() =>
                          void insertKindAtCursor({ type: "audio", action: "play", channel: "music", file: a.rel_path, fadein: "1.0", fadeout: null, loop_audio: null })
                        }
                      >
                        <SilkIcon name="music" size={11} /> BGM
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        className="win98-btn-compact flex-1 !min-h-[18px] text-[9.5px]"
                        onClick={() =>
                          void insertKindAtCursor({ type: "audio", action: "play", channel: "sound", file: a.rel_path, fadein: null, fadeout: null, loop_audio: null })
                        }
                      >
                        <SilkIcon name="sound" size={11} /> 효과음
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={`${a.name} 메뉴 열기`}
                        title="오디오 메뉴"
                        className="win98-btn-compact !min-h-[18px] !px-1 text-[9.5px] font-bold touch-only-action"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          openContextMenu({
                            x: rect.left,
                            y: rect.bottom,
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
                                  void insertKindAtCursor({ type: "audio", action: "play", channel: "music", file: a.rel_path, fadein: "1.0", fadeout: null, loop_audio: null }),
                              },
                              {
                                id: "audio-sfx",
                                label: "효과음으로 삽입 (sound)",
                                icon: "sound",
                                onSelect: () =>
                                  void insertKindAtCursor({ type: "audio", action: "play", channel: "sound", file: a.rel_path, fadein: null, fadeout: null, loop_audio: null }),
                              },
                              { type: "separator" },
                              {
                                id: "audio-add-more",
                                label: "오디오 파일 추가 (audio/)",
                                icon: "audio_add",
                                onSelect: () => void triggerImport("audio", "audio"),
                              },
                            ],
                          });
                        }}
                      >
                        ⋯
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. CHARACTERS & PROPERTY VIEWER TAB */}
        {sidebarTab === "characters" && !selectedChar && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5 border-b border-[var(--ui-border)] pb-1">
              <span className="text-[10px] font-bold text-[var(--ui-accent)]">
                캐릭터 ({filteredChars.length})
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

            {allCustomTags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setCharTagFilter("all")}
                  className={`win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px] ${charTagFilter === "all" ? "is-active text-[var(--ui-accent)]" : ""}`}
                >
                  전체
                </button>
                {allCustomTags.map((tg) => (
                  <button
                    key={tg}
                    type="button"
                    onClick={() => setCharTagFilter(tg)}
                    className={`win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px] ${charTagFilter === tg ? "is-active text-[var(--ui-accent)]" : ""}`}
                  >
                    #{tg}
                  </button>
                ))}
              </div>
            )}

            {showAddChar && (
              <div className="win98-raised p-1.5 space-y-1.5">
                <input value={newVar} onChange={(e) => { setNewVar(e.target.value); setAddCharError(null); }} placeholder="변수명 (예: e)" className="w-full h-[22px] px-1" />
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="표시 이름 (예: Eileen)" className="w-full h-[22px] px-1" />
                <div className="flex gap-1">
                  <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} className="w-8 h-[22px]" aria-label="화자 이름 색상" />
                  <input list="new-char-img-tags" value={newImgTag} onChange={(e) => setNewImgTag(e.target.value)} placeholder="이미지 태그(선택)" className="flex-1 min-w-0 h-[22px] px-1" />
                  <datalist id="new-char-img-tags">
                    {candidateImageTags.map((t) => <option key={t} value={t} />)}
                  </datalist>
                </div>
                {addCharError && <div role="alert" className="text-[10px] text-[var(--ui-danger)]">{addCharError}</div>}
                <button type="button" className="win98-btn-compact w-full win98-btn-primary" onClick={() => void handleAddCharacter()}>
                  Character 정의 삽입
                </button>
              </div>
            )}

            <div
              role="listbox"
              aria-label="캐릭터 목록"
              onKeyDown={(e) => {
                if (isImeComposing(e) || isButtonPress(e) || filteredChars.length === 0) return;
                const next = computeRovingIndex(focusedCharIdx, filteredChars.length, e.key, { orientation: "vertical" });
                if (next !== null) {
                  e.preventDefault();
                  setFocusedCharIdx(next);
                  bodyRef.current?.querySelector<HTMLElement>(`[data-char-idx="${next}"]`)?.focus();
                  return;
                }
                const ch = filteredChars[focusedCharIdx];
                if (!ch) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedCharacterVar(ch.var_name);
                }
              }}
              className="space-y-1.5"
            >
              {filteredChars.map((ch, idx) => {
                const isFocused = idx === focusedCharIdx;
                const prof = allProfiles[ch.var_name];
                const customTags = charTagsMap[ch.var_name] ?? [];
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
                    onClick={() => setSelectedCharacterVar(ch.var_name)}
                    onDragStart={(e) =>
                      setDragPayload(e, { kind: "character", varName: ch.var_name, displayName: ch.display_name })
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setFocusedCharIdx(idx);
                      openContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        label: `${ch.display_name} 메뉴`,
                        triggerEl: e.currentTarget,
                        items: [
                          {
                            id: "char-viewer",
                            label: "속성 뷰어 열기 (스프라이트 · 태그)",
                            shortcut: "Enter",
                            icon: "person_search",
                            onSelect: () => setSelectedCharacterVar(ch.var_name),
                          },
                          {
                            id: "char-def",
                            label: `정의 이동 (${ch.file}:L${ch.line})`,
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
                              void insertKindAtCursor({ type: "dialogue", speaker: ch.var_name, attrs: [], text: "새 대사", transition: null }),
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
                    className="win98-raised p-1.5 space-y-1 cursor-pointer hover:border-[var(--ui-accent)] ui-focus-inset"
                    title="클릭: 캐릭터 속성 뷰어 · 드래그: 대사 삽입 · 우클릭: 메뉴"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 rounded-sm border border-[var(--ui-border-strong)] shrink-0"
                        style={{ backgroundColor: ch.color ?? "transparent" }}
                        title={ch.color ?? "지정된 색 없음 (또는 변수·식)"}
                      />
                      <span className="text-[11px] font-bold truncate">{ch.display_name}</span>
                      <code className="ml-auto px-1 ui-code-chip text-[10px] text-[var(--ui-accent)]">
                        {ch.var_name}
                      </code>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[9.5px]">
                      {prof?.effectiveTag ? (
                        <span className="px-1 ui-badge font-mono text-[var(--ui-accent)]">
                          {prof.tagSource === "explicit" ? `img:${prof.effectiveTag}` : `자동:${prof.effectiveTag}`}
                        </span>
                      ) : (
                        <span className="px-1 ui-badge ui-muted">태그 미지정</span>
                      )}
                      {customTags.map((tg) => (
                        <span key={tg} className="px-1 ui-badge text-[var(--ui-badge-purple)]">
                          #{tg}
                        </span>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1 items-center justify-between text-[10px] ui-muted">
                      <span>
                        대사 {prof?.dialogueCount ?? 0}줄 · 스프라이트 {prof?.availableSprites.length ?? 0}종
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`${ch.display_name} 메뉴`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const r = e.currentTarget.getBoundingClientRect();
                            e.currentTarget.closest("[data-char-idx]")?.dispatchEvent(
                              new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left, clientY: r.bottom + 4 }),
                            );
                          }}
                          className="touch-only-action win98-btn-compact !min-h-[20px] !min-w-[20px] !px-1 text-[10px]"
                        >
                          ⋯
                        </button>
                        <button
                          type="button"
                          tabIndex={-1}
                          className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px]"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCharacterVar(ch.var_name);
                          }}
                        >
                          캐릭터 속성
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 4B. CHARACTER PROPERTY VIEWER DETAIL */}
        {sidebarTab === "characters" && selectedChar && selectedProfile && (
          <div className="space-y-2 text-[10.5px]">
            {/* Top Navigation Bar */}
            <div className="flex items-center gap-1 border-b border-[var(--ui-border)] pb-1">
              <button
                type="button"
                onClick={() => setSelectedCharacterVar(null)}
                className="win98-btn-compact !min-h-[20px] !py-0 !px-1.5 text-[10px] shrink-0"
              >
                <SilkIcon name="arrow_left" size={11} /> 목록
              </button>
              <div className="flex items-center gap-0.5 overflow-x-auto min-w-0 flex-1">
                {charList.map((ch) => (
                  <button
                    key={`${ch.file}:${ch.var_name}:${ch.line}`}
                    type="button"
                    onClick={() => setSelectedCharacterVar(ch.var_name)}
                    className={`win98-btn-compact !min-h-[20px] !py-0 !px-1.5 text-[9.5px] shrink-0 ${
                      ch.var_name === selectedChar.var_name ? "is-active text-[var(--ui-accent)] font-bold" : ""
                    }`}
                  >
                    {ch.display_name}
                  </button>
                ))}
              </div>
            </div>

            {/* Definition & Image Tag Assignment Card */}
            <div className="win98-raised p-1.5 space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-[11px] flex items-center gap-1 truncate">
                  <span
                    className="w-4 h-4 rounded-sm border border-[var(--ui-border-strong)] shrink-0"
                    style={{ backgroundColor: editColor || "transparent" }}
                  />
                  <span className="truncate">{selectedChar.display_name}</span>
                  <code className="px-1 ui-code-chip text-[9.5px] text-[var(--ui-accent)]">
                    {selectedChar.var_name}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void openFile(selectedChar.file, selectedChar.line);
                    requestFocus("code");
                  }}
                  title="정의 줄로 이동"
                  className="win98-plain-btn text-[9.5px] font-mono text-[var(--ui-accent)] underline shrink-0"
                >
                  {selectedChar.file}:L{selectedChar.line}
                </button>
              </div>

              <label className="block space-y-0.5">
                <span className="text-[9.5px] ui-muted">표시 이름</span>
                <input
                  type="text"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full h-[22px] px-1.5 text-[10.5px]"
                />
              </label>

              <div className="flex items-end gap-1">
                <label className="space-y-0.5 shrink-0">
                  <span className="text-[9.5px] ui-muted block">화자 색</span>
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(editColor) ? editColor : "#ffffff"}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="w-7 h-[22px]"
                    aria-label="캐릭터 색상 피커"
                  />
                </label>
                <input
                  type="text"
                  value={editColor}
                  onChange={(e) => setEditColor(e.target.value)}
                  placeholder="색 없음"
                  aria-label="캐릭터 색상 HEX"
                  className="w-[74px] h-[22px] px-1 font-mono text-[10px]"
                />
                <label className="flex-1 min-w-0 space-y-0.5">
                  <span className="text-[9.5px] ui-muted block">이미지 태그 (image=)</span>
                  <input
                    type="text"
                    list="char-viewer-img-tags"
                    value={editImageTag}
                    onChange={(e) => setEditImageTag(e.target.value)}
                    placeholder="예: sylvie"
                    className="w-full h-[22px] px-1 font-mono text-[10px]"
                  />
                  <datalist id="char-viewer-img-tags">
                    {candidateImageTags.map((t) => <option key={t} value={t} />)}
                  </datalist>
                </label>
              </div>

              {!editColor && (
                <div className="text-[9.5px] ui-muted">
                  {selectedColorExpr
                    ? <>화자 색: 스크립트의 식 <code className="font-mono">{selectedColorExpr}</code> 유지 (색을 고르면 바뀝니다)</>
                    : selectedChar.color ? "적용하면 화자 색 지정이 지워집니다" : "화자 색 없음 (기본 색 사용)"}
                </div>
              )}

              {!selectedChar.image_tag && candidateImageTags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[9.5px] ui-muted">추천 연결:</span>
                  {candidateImageTags.slice(0, 4).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setEditImageTag(tag);
                        void updateCharacterDef(selectedChar, {
                          display_name: editDisplayName,
                          color: editColor || null,
                          image_tag: tag,
                        });
                      }}
                      className="win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9.5px] font-mono text-[var(--ui-accent)]"
                    >
                      image=&quot;{tag}&quot; 지정
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  void updateCharacterDef(selectedChar, {
                    display_name: editDisplayName,
                    color: editColor || null,
                    image_tag: editImageTag.trim() || null,
                  })
                }
                className="win98-btn-compact win98-btn-primary w-full !min-h-[22px]"
              >
                <SilkIcon name="accept" size={11} /> 정의 스크립트에 적용
              </button>
            </div>

            {/* Custom Classification Tags */}
            <div className="win98-raised p-1.5 space-y-1.5">
              <div className="font-bold text-[10px] flex items-center gap-1 text-[var(--ui-accent)]">
                <SilkIcon name="sell" size={12} /> 커스텀 분류 태그
              </div>
              <div className="flex flex-wrap gap-1">
                {(charTagsMap[selectedChar.var_name] ?? []).map((tg) => (
                  <span key={tg} className="inline-flex items-center gap-0.5 px-1.5 py-0.5 ui-badge text-[9.5px]">
                    #{tg}
                    <button
                      type="button"
                      aria-label={`${tg} 태그 삭제`}
                      onClick={() =>
                        updateCharCustomTags(
                          selectedChar.var_name,
                          (charTagsMap[selectedChar.var_name] ?? []).filter((x) => x !== tg),
                        )
                      }
                      className="win98-plain-btn text-[10px] leading-none opacity-75 hover:opacity-100"
                    >
                      ×
                    </button>
                  </span>
                ))}
                {(charTagsMap[selectedChar.var_name] ?? []).length === 0 && (
                  <span className="text-[9.5px] ui-muted">지정된 태그 없음</span>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {PRESET_CHAR_TAGS.filter((p) => !(charTagsMap[selectedChar.var_name] ?? []).includes(p)).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleAddCustomTag(selectedChar.var_name, p)}
                    className="win98-btn-compact !min-h-[18px] !py-0 !px-1 text-[9px]"
                  >
                    + {p}
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={newCustomTag}
                  onChange={(e) => setNewCustomTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (isImeComposing(e)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomTag(selectedChar.var_name, newCustomTag);
                    }
                  }}
                  placeholder="새 태그 입력 후 Enter"
                  aria-label="커스텀 캐릭터 태그"
                  className="flex-1 min-w-0 h-[21px] px-1 text-[10px]"
                />
                <button
                  type="button"
                  onClick={() => handleAddCustomTag(selectedChar.var_name, newCustomTag)}
                  className="win98-btn-compact !min-h-[21px] !px-1.5 text-[9.5px]"
                >
                  추가
                </button>
              </div>
            </div>

            {/* Sprites Viewer */}
            <div className="win98-raised p-1.5 space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-[10px] text-[var(--ui-accent)] flex items-center gap-1">
                  <SilkIcon name="images" size={12} />
                  스프라이트
                  {selectedProfile.effectiveTag && (
                    <code className="text-[9px] font-mono ui-code-chip px-1">{selectedProfile.effectiveTag}</code>
                  )}
                </span>
                <div className="flex gap-0.5">
                  <button
                    type="button"
                    onClick={() => setSpriteViewTab("used")}
                    className={`win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9px] ${spriteViewTab === "used" ? "is-active" : ""}`}
                  >
                    사용됨 ({selectedProfile.usedSprites.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpriteViewTab("all")}
                    className={`win98-btn-compact !min-h-[18px] !py-0 !px-1.5 text-[9px] ${spriteViewTab === "all" ? "is-active" : ""}`}
                  >
                    보유 ({selectedProfile.availableSprites.length})
                  </button>
                </div>
              </div>

              {!selectedProfile.effectiveTag ? (
                <div className="p-2 text-[10px] ui-muted win98-inset space-y-1.5">
                  <p>연결된 이미지 태그가 없습니다. 위 입력란에서 태그를 지정하거나 아래 버튼으로 연결하세요.</p>
                  <div className="flex flex-wrap gap-1">
                    {candidateImageTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setEditImageTag(tag);
                          void updateCharacterDef(selectedChar, {
                            display_name: editDisplayName,
                            color: editColor || null,
                            image_tag: tag,
                          });
                        }}
                        className="win98-btn-compact !min-h-[18px] !px-1.5 text-[9.5px] font-mono"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              ) : spriteViewTab === "used" ? (
                <div className="space-y-1 max-h-[240px] overflow-y-auto">
                  {selectedProfile.usedSprites.length === 0 ? (
                    <div className="text-[10px] ui-muted p-2 text-center">스크립트에서 사용된 스프라이트가 없습니다.</div>
                  ) : (
                    selectedProfile.usedSprites.map((u) => {
                      const url = assetUrl(u.asset?.abs_path, projectIndex?.game_path);
                      const first = u.occurrences[0];
                      return (
                        <div
                          key={u.spec}
                          onContextMenu={(e) => {
                            if (!u.asset) return;
                            e.preventDefault();
                            e.stopPropagation();
                            openSpriteContextMenu(u.asset, first, e.clientX, e.clientY);
                          }}
                          className="flex items-center gap-1.5 p-1 win98-inset"
                        >
                          <button
                            type="button"
                            onClick={() => u.asset && openImageLightbox(u.asset)}
                            className="win98-plain-btn w-9 h-9 checkerboard-bg shrink-0 overflow-hidden flex items-center justify-center rounded-sm"
                          >
                            {url ? (
                              <img src={url} alt={u.spec} className="h-full object-contain" />
                            ) : (
                              <SilkIcon name="picture" size={12} />
                            )}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="font-mono font-bold text-[9.5px] truncate">{u.spec}</div>
                            <div className="flex items-center gap-1 text-[9px] ui-muted">
                              <span className="px-1 ui-badge">{u.count}회</span>
                              {first && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void openFile(first.file, first.line);
                                    requestFocus("code");
                                  }}
                                  className="win98-plain-btn underline font-mono text-[var(--ui-accent)] truncate"
                                >
                                  {first.file}:L{first.line}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1 max-h-[260px] overflow-y-auto">
                  {selectedProfile.availableSprites.length === 0 ? (
                    <div className="col-span-2 text-[10px] ui-muted p-2 text-center">일치하는 스프라이트 파일이 없습니다.</div>
                  ) : (
                    selectedProfile.availableSprites.map((img) => {
                      const url = assetUrl(img.abs_path, projectIndex?.game_path);
                      return (
                        <div
                          key={`${img.rel_path}\n${img.spec}`}
                          draggable
                          onDragStart={(e) => setDragPayload(e, { kind: "image", spec: img.spec, relPath: img.rel_path, isBg: false })}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openSpriteContextMenu(img, img.firstOccurrence, e.clientX, e.clientY);
                          }}
                          className="win98-inset p-1 space-y-0.5 cursor-grab"
                        >
                          <button
                            type="button"
                            onClick={() => openImageLightbox(img)}
                            className="win98-plain-btn w-full h-16 checkerboard-bg flex items-center justify-center overflow-hidden rounded-sm"
                          >
                            {url ? (
                              <img src={url} alt={img.spec} draggable={false} className="h-full object-contain" />
                            ) : (
                              <SilkIcon name="picture" size={12} />
                            )}
                          </button>
                          <div className="font-mono text-[9px] truncate font-bold" title={img.spec}>
                            {img.attrs.join(" ") || img.spec}
                          </div>
                          <div className="flex items-center justify-between text-[8.5px]">
                            <span className={img.usageCount > 0 ? "text-[var(--ui-success)] font-bold" : "ui-muted"}>
                              {img.usageCount > 0 ? `사용 ${img.usageCount}회` : "미사용"}
                            </span>
                            {img.firstOccurrence && (
                              <button
                                type="button"
                                onClick={() => {
                                  void openFile(img.firstOccurrence!.file, img.firstOccurrence!.line);
                                  requestFocus("code");
                                }}
                                className="win98-plain-btn font-mono underline text-[var(--ui-accent)]"
                              >
                                L{img.firstOccurrence.line}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Dialogue Stats */}
            <div className="win98-raised p-1.5 space-y-1">
              <div className="font-bold text-[10px] text-[var(--ui-accent)]">
                대사 통계 ({selectedProfile.dialogueCount}줄)
              </div>
              {selectedProfile.dialogueSamples.length === 0 ? (
                <div className="text-[9.5px] ui-muted">대사 기록 없음</div>
              ) : (
                <div className="space-y-0.5 max-h-[120px] overflow-y-auto">
                  {selectedProfile.dialogueSamples.slice(0, 6).map((s, i) => (
                    <button
                      key={`${s.file}-${s.line}-${i}`}
                      type="button"
                      onClick={() => {
                        void openFile(s.file, s.line);
                        requestFocus("code");
                      }}
                      className="win98-plain-btn w-full text-left px-1 py-0.5 rounded-sm ui-row-hover flex items-center gap-1 text-[9.5px]"
                    >
                      <span className="font-mono text-[var(--ui-accent)] shrink-0">L{s.line}</span>
                      <span className="truncate">{s.text}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 목록에서 가려져도 재생 중인 소리를 멈출 수 있게 항상 보인다 */}
      {playingAudio && (
        <div className="win98-raised shrink-0 flex items-center gap-1 p-1 text-[10px]">
          <button
            type="button"
            className="win98-btn-compact !px-1.5 !min-h-[20px] shrink-0"
            onClick={() => {
              audioRef.current?.pause();
              setPlayingAudio(null);
            }}
          >
            <SilkIcon name="control_stop_blue" size={12} /> 정지
          </button>
          <span className="truncate font-mono" title={playingAudio}>{playingAudio}</span>
        </div>
      )}
    </div>
  );
}
