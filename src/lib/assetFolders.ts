import { isWindowsReservedName } from "./projectHelpers";
import { deriveImageSpec } from "./renpyParser";

export type AssetTabKind = "gui" | "image" | "audio";

export interface FolderNode {
  path: string;
  name: string;
  depth: number;
  directCount: number;
  totalCount: number;
  children: FolderNode[];
}

export function normalizeRelDir(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
}

export function parentDirOf(relPath: string): string {
  const clean = normalizeRelDir(relPath);
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(0, idx) : "";
}

function belongsToKind(kind: "image" | "audio", dir: string): boolean {
  const lower = dir.toLowerCase();
  if (kind === "image") {
    return lower === "images" || lower.startsWith("images/") || lower === "gui" || lower.startsWith("gui/");
  }
  return dir === "" || lower === "audio" || lower.startsWith("audio/");
}

function addAncestors(target: Set<string>, dir: string): void {
  const clean = normalizeRelDir(dir);
  if (!clean) {
    target.add("");
    return;
  }
  const parts = clean.split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur = cur ? `${cur}/${part}` : part;
    target.add(cur);
  }
}

export function buildAssetFolderTree(
  kind: "image" | "audio",
  relPaths: string[],
  extraFolders: string[] = [],
): FolderNode[] {
  const directCounts = new Map<string, number>();
  const allDirs = new Set<string>();

  if (kind === "image") {
    allDirs.add("images");
  } else {
    allDirs.add("audio");
  }

  for (const extra of extraFolders) {
    const clean = normalizeRelDir(extra);
    if (clean && belongsToKind(kind, clean)) {
      addAncestors(allDirs, clean);
    }
  }

  let hasRootAudio = false;
  for (const rel of relPaths) {
    const dir = parentDirOf(rel);
    if (!belongsToKind(kind, dir)) continue;
    if (dir === "" && kind === "audio") {
      hasRootAudio = true;
    }
    addAncestors(allDirs, dir);
    directCounts.set(dir, (directCounts.get(dir) ?? 0) + 1);
  }

  if (kind === "image" && [...allDirs].some((d) => d === "gui" || d.startsWith("gui/"))) {
    allDirs.add("gui");
  }
  if (kind === "audio" && hasRootAudio) {
    allDirs.add("");
  }

  const nodeMap = new Map<string, FolderNode>();
  for (const path of allDirs) {
    const name = path === "" ? "game/ 루트" : path.split("/").pop() ?? path;
    nodeMap.set(path, {
      path,
      name,
      depth: path === "" ? 0 : path.split("/").length - 1,
      directCount: directCounts.get(path) ?? 0,
      totalCount: 0,
      children: [],
    });
  }

  const roots: FolderNode[] = [];
  for (const node of nodeMap.values()) {
    if (node.path === "") {
      roots.push(node);
      continue;
    }
    const parent = parentDirOf(node.path);
    if (parent && nodeMap.has(parent)) {
      nodeMap.get(parent)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortOrder = (a: FolderNode, b: FolderNode): number => {
    // Keep canonical order: images before gui; audio before game/ root
    const rank = (p: string) => {
      if (p === "images" || p === "audio") return 0;
      if (p === "gui" || p === "") return 2;
      return 1;
    };
    const r = rank(a.path) - rank(b.path);
    if (r !== 0) return r;
    return a.name.localeCompare(b.name, "ko");
  };

  const finalize = (node: FolderNode, depth: number): number => {
    node.depth = depth;
    node.children.sort(sortOrder);
    let total = node.directCount;
    for (const child of node.children) {
      total += finalize(child, depth + 1);
    }
    node.totalCount = total;
    return total;
  };

  roots.sort(sortOrder);
  for (const root of roots) finalize(root, 0);
  return roots;
}

export function flattenFolderTree(nodes: FolderNode[]): FolderNode[] {
  const out: FolderNode[] = [];
  const walk = (list: FolderNode[]) => {
    for (const n of list) {
      out.push(n);
      walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

export function listFolderChoices(
  kind: "image" | "audio",
  relPaths: string[],
  extraFolders: string[] = [],
): string[] {
  const tree = buildAssetFolderTree(kind, relPaths, extraFolders);
  const paths = flattenFolderTree(tree).map((n) => n.path);
  if (kind === "audio" && !paths.includes("")) {
    paths.push("");
  }
  return paths;
}

export function normalizeNewFolderPath(
  kind: "image" | "audio",
  parentFolder: string,
  rawName: string,
): { ok: true; path: string } | { ok: false; error: string } {
  const trimmed = rawName.trim().replace(/\\/g, "/");
  if (!trimmed) {
    return { ok: false, error: "폴더 이름을 입력하세요" };
  }
  const segments = trimmed.split("/").map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) {
    return { ok: false, error: "폴더 이름을 입력하세요" };
  }
  for (const seg of segments) {
    if (seg === "." || seg === "..") {
      return { ok: false, error: "상위 경로(..)는 사용할 수 없습니다" };
    }
    if (/[<>:"|?*\x00-\x1f]/.test(seg) || seg.endsWith(".")) {
      return { ok: false, error: `폴더 이름에 사용할 수 없는 문자가 있습니다: ${seg}` };
    }
    if (isWindowsReservedName(seg)) {
      return { ok: false, error: `Windows 예약 이름은 폴더 이름으로 사용할 수 없습니다: ${seg}` };
    }
  }
  const baseDefault = kind === "image" ? "images" : "audio";
  const cleanParent = normalizeRelDir(parentFolder);
  const parent = cleanParent && belongsToKind(kind, cleanParent) ? cleanParent : baseDefault;
  const full = `${parent}/${segments.join("/")}`;
  if (!belongsToKind(kind, full)) {
    return {
      ok: false,
      error: kind === "image" ? "이미지 폴더는 images/ 또는 gui/ 아래여야 합니다" : "오디오 폴더는 audio/ 아래여야 합니다",
    };
  }
  return { ok: true, path: full };
}

export function filterAssetsInFolder<T extends { rel_path: string }>(
  items: T[],
  selectedFolder: string | null,
  includeSubfolders: boolean,
  query: string,
): T[] {
  const term = query.trim().toLowerCase();
  return items.filter((item) => {
    const cleanRel = normalizeRelDir(item.rel_path);
    if (selectedFolder !== null) {
      const dir = parentDirOf(cleanRel);
      if (selectedFolder === "") {
        if (dir !== "" && !includeSubfolders) return false;
      } else if (includeSubfolders) {
        if (dir !== selectedFolder && !dir.startsWith(`${selectedFolder}/`)) return false;
      } else if (dir !== selectedFolder) {
        return false;
      }
    }
    if (term) {
      return cleanRel.toLowerCase().includes(term);
    }
    return true;
  });
}

export function listDirectChildFolders(
  tree: FolderNode[],
  selectedFolder: string | null,
): FolderNode[] {
  if (selectedFolder === null) return tree;
  const found = flattenFolderTree(tree).find((n) => n.path === selectedFolder);
  return found ? found.children : [];
}

export function previewMoveImpact(
  kind: "image" | "audio",
  fromRel: string,
  targetFolder: string,
): { nextRel: string; oldSpec?: string; newSpec?: string; specChanged: boolean } {
  const cleanFrom = normalizeRelDir(fromRel);
  const fileName = cleanFrom.split("/").pop() ?? cleanFrom;
  const cleanTarget = normalizeRelDir(targetFolder);
  const nextRel = cleanTarget ? `${cleanTarget}/${fileName}` : fileName;
  if (kind === "image") {
    const oldSpec = deriveImageSpec(cleanFrom).spec;
    const newSpec = deriveImageSpec(nextRel).spec;
    return {
      nextRel,
      oldSpec,
      newSpec,
      specChanged: oldSpec !== newSpec,
    };
  }
  return {
    nextRel,
    specChanged: false,
  };
}
