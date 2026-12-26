import type { SilkIconName } from "../components/SilkIcon";

export type DockPaneId =
  | "sidebar"
  | "preview"
  | "timeline"
  | "blocks"
  | "code"
  | "inspector"
  | "console";

export type DockDropZone = "left" | "right" | "top" | "bottom" | "tab" | "swap";

export type DockNode =
  | { type: "leaf"; id: string; pane: DockPaneId }
  | { type: "tabs"; id: string; panes: DockPaneId[]; activePane: DockPaneId }
  | { type: "split"; id: string; direction: "row" | "column"; sizes: number[]; children: DockNode[] };

export const ALL_DOCK_PANES: DockPaneId[] = [
  "sidebar",
  "preview",
  "timeline",
  "blocks",
  "code",
  "inspector",
  "console",
];

export interface DockPaneMeta {
  id: DockPaneId;
  title: string;
  shortTitle: string;
  icon: SilkIconName;
  minPct: number;
  hints: string;
}

export const PANE_META: Record<DockPaneId, DockPaneMeta> = {
  sidebar: {
    id: "sidebar",
    title: "탐색기",
    shortTitle: "탐색기",
    icon: "folder_explore",
    minPct: 12,
    hints: "1~4 탭 전환 · ↑/↓/←/→ 트리 탐색 · / 검색 · Enter 열기",
  },
  preview: {
    id: "preview",
    title: "장면 프리뷰",
    shortTitle: "프리뷰",
    icon: "eye",
    minPct: 12,
    hints: "←/→ 장면 이동 · Enter 대사 편집 · Z 확대 · B 배경 줄 · Space 재생",
  },
  timeline: {
    id: "timeline",
    title: "타임라인",
    shortTitle: "타임라인",
    icon: "timeline_marker",
    minPct: 8,
    hints: "←/→ 이벤트 이동 · Shift+←/→ 1줄 · ↑/↓ 시각전환 · Home/End · Space 재생 · S 범위 · V 필터",
  },
  blocks: {
    id: "blocks",
    title: "시나리오 블록",
    shortTitle: "블록",
    icon: "application_view_list",
    minPct: 12,
    hints: "↑/↓ 선택 · Alt+↑/↓ 순서 · Ctrl+D 복제 · Enter 편집 · Ins 추가 · Del 삭제",
  },
  code: {
    id: "code",
    title: "코드 에디터",
    shortTitle: "코드",
    icon: "page_code",
    minPct: 12,
    hints: "Ctrl+F 찾기 · Ctrl+/ 주석 · Alt+↑/↓ 줄 이동 · Ctrl+M Tab모드 · Esc 나가기",
  },
  inspector: {
    id: "inspector",
    title: "속성 인스펙터",
    shortTitle: "인스펙터",
    icon: "wrench",
    minPct: 12,
    hints: "Ctrl+Enter 적용 · Esc 되돌리기 · Alt+PgUp/PgDn 이전·다음 블록",
  },
  console: {
    id: "console",
    title: "실행 콘솔",
    shortTitle: "콘솔",
    icon: "application_xp_terminal",
    minPct: 10,
    hints: "↑/↓ 로그 탐색 · Enter 오류 줄 이동 · Ctrl+L 비우기",
  },
};

let seq = 1;
export function makeDockId(prefix = "dn"): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}`;
}

export function isValidPaneId(raw: unknown): raw is DockPaneId {
  return typeof raw === "string" && (ALL_DOCK_PANES as string[]).includes(raw);
}

export function cloneDockTree(node: DockNode): DockNode {
  if (node.type === "leaf") return { ...node };
  if (node.type === "tabs") return { ...node, panes: [...node.panes] };
  return {
    ...node,
    sizes: [...node.sizes],
    children: node.children.map(cloneDockTree),
  };
}

export function listVisiblePanes(root: DockNode): DockPaneId[] {
  if (root.type === "leaf") return [root.pane];
  if (root.type === "tabs") return [...root.panes];
  return root.children.flatMap(listVisiblePanes);
}

export function hasPane(root: DockNode, pane: DockPaneId): boolean {
  return listVisiblePanes(root).includes(pane);
}

export function minPctForNode(node: DockNode): number {
  if (node.type === "leaf") return PANE_META[node.pane].minPct;
  if (node.type === "tabs") return 12;
  return 12;
}

export function normalizeSizes(sizes: number[], minPcts?: number[]): number[] {
  const n = sizes.length;
  if (n === 0) return [];
  if (n === 1) return [100];

  const clean = sizes.map((v) => (Number.isFinite(v) && v > 0 ? v : 100 / n));
  const sum = clean.reduce((a, b) => a + b, 0) || 1;
  let pct = clean.map((v) => (v / sum) * 100);

  if (minPcts && minPcts.length === n) {
    const mins = minPcts.map((m) => Math.max(4, m));
    const minSum = mins.reduce((a, b) => a + b, 0);
    if (minSum <= 100) {
      let deficit = 0;
      let flexTotal = 0;
      pct = pct.map((v, i) => {
        if (v < mins[i]) {
          deficit += mins[i] - v;
          return mins[i];
        }
        flexTotal += v - mins[i];
        return v;
      });
      if (deficit > 0 && flexTotal > 0) {
        pct = pct.map((v, i) => {
          if (v <= mins[i]) return v;
          return v - ((v - mins[i]) / flexTotal) * deficit;
        });
      }
    }
  }

  const rounded = pct.map((v) => Math.round(v * 100) / 100);
  const diff = Math.round((100 - rounded.reduce((a, b) => a + b, 0)) * 100) / 100;
  rounded[rounded.length - 1] = Math.round((rounded[rounded.length - 1] + diff) * 100) / 100;
  return rounded;
}

function findTabsGroupOfPane(root: DockNode, pane: DockPaneId): { id: string; panes: DockPaneId[] } | null {
  if (root.type === "tabs") {
    return root.panes.includes(pane) ? { id: root.id, panes: root.panes } : null;
  }
  if (root.type === "split") {
    for (const c of root.children) {
      const hit = findTabsGroupOfPane(c, pane);
      if (hit) return hit;
    }
  }
  return null;
}

export function removePane(root: DockNode, pane: DockPaneId): DockNode | null {
  if (root.type === "leaf") {
    return root.pane === pane ? null : root;
  }
  if (root.type === "tabs") {
    if (!root.panes.includes(pane)) return root;
    const nextPanes = root.panes.filter((p) => p !== pane);
    if (nextPanes.length === 0) return null;
    if (nextPanes.length === 1) {
      return { type: "leaf", id: root.id, pane: nextPanes[0] };
    }
    const activePane = root.activePane === pane ? nextPanes[0] : root.activePane;
    return { ...root, panes: nextPanes, activePane };
  }
  const nextChildren: DockNode[] = [];
  const nextSizes: number[] = [];
  let changed = false;

  root.children.forEach((child, idx) => {
    const updated = removePane(child, pane);
    if (updated !== child) changed = true;
    if (updated) {
      nextChildren.push(updated);
      nextSizes.push(root.sizes[idx] ?? 100 / root.children.length);
    }
  });

  if (!changed) return root;
  if (nextChildren.length === 0) return null;
  if (nextChildren.length === 1) return nextChildren[0];
  return {
    ...root,
    children: nextChildren,
    sizes: normalizeSizes(nextSizes, nextChildren.map(minPctForNode)),
  };
}

export function swapPanes(root: DockNode, a: DockPaneId, b: DockPaneId): DockNode {
  if (a === b) return root;
  if (root.type === "leaf") {
    if (root.pane === a) return { ...root, pane: b };
    if (root.pane === b) return { ...root, pane: a };
    return root;
  }
  if (root.type === "tabs") {
    const hasA = root.panes.includes(a);
    const hasB = root.panes.includes(b);
    if (!hasA && !hasB) return root;
    const nextPanes = root.panes.map((p) => (p === a ? b : p === b ? a : p));
    const activePane = root.activePane === a ? b : root.activePane === b ? a : root.activePane;
    return { ...root, panes: nextPanes, activePane };
  }
  return { ...root, children: root.children.map((c) => swapPanes(c, a, b)) };
}

function insertRelativeToTarget(
  node: DockNode,
  source: DockPaneId,
  target: DockPaneId,
  zone: Exclude<DockDropZone, "swap">,
): DockNode {
  if (node.type === "leaf") {
    if (node.pane !== target) return node;
    if (zone === "tab") {
      return { type: "tabs", id: makeDockId("tabs"), panes: [node.pane, source], activePane: source };
    }
    const sourceLeaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane: source };
    const direction = zone === "left" || zone === "right" ? "row" : "column";
    const before = zone === "left" || zone === "top";
    const children = before ? [sourceLeaf, node] : [node, sourceLeaf];
    const sizes =
      direction === "column" && source === "timeline"
        ? before
          ? [22, 78]
          : [78, 22]
        : direction === "column" && target === "timeline"
          ? before
            ? [78, 22]
            : [22, 78]
          : [50, 50];
    return {
      type: "split",
      id: makeDockId("split"),
      direction,
      sizes: normalizeSizes(sizes, children.map(minPctForNode)),
      children,
    };
  }
  if (node.type === "tabs") {
    if (!node.panes.includes(target)) return node;
    if (zone === "tab") {
      if (node.panes.includes(source)) return { ...node, activePane: source };
      return { ...node, panes: [...node.panes, source], activePane: source };
    }
    const sourceLeaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane: source };
    const direction = zone === "left" || zone === "right" ? "row" : "column";
    const before = zone === "left" || zone === "top";
    const children = before ? [sourceLeaf, node] : [node, sourceLeaf];
    return {
      type: "split",
      id: makeDockId("split"),
      direction,
      sizes: normalizeSizes([50, 50], children.map(minPctForNode)),
      children,
    };
  }
  return {
    ...node,
    children: node.children.map((c) => insertRelativeToTarget(c, source, target, zone)),
  };
}

export function movePane(root: DockNode, source: DockPaneId, target: DockPaneId, zone: DockDropZone): DockNode {
  if (source === target) return root;
  if (zone === "swap") {
    return swapPanes(root, source, target);
  }
  const sourceGroup = findTabsGroupOfPane(root, source);
  const targetGroup = findTabsGroupOfPane(root, target);
  if (zone === "tab" && sourceGroup && targetGroup && sourceGroup.id === targetGroup.id) {
    return setActiveTabInGroup(root, sourceGroup.id, source);
  }

  const withoutSource = removePane(root, source);
  if (!withoutSource) {
    return { type: "leaf", id: makeDockId("leaf"), pane: source };
  }
  if (!hasPane(withoutSource, target)) {
    return root;
  }
  return insertRelativeToTarget(withoutSource, source, target, zone);
}

export function addPane(root: DockNode, pane: DockPaneId): DockNode {
  if (hasPane(root, pane)) return activatePaneInTabs(root, pane);
  const visible = listVisiblePanes(root);

  if (pane === "console") {
    const leaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane };
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "column",
      sizes: normalizeSizes([78, 22], [12, minPctForNode(leaf)]),
      children: [root, leaf],
    };
  }
  if (pane === "sidebar") {
    const leaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane };
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "row",
      sizes: normalizeSizes([18, 82], [minPctForNode(leaf), 12]),
      children: [leaf, root],
    };
  }
  if (pane === "inspector") {
    const leaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane };
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "row",
      sizes: normalizeSizes([80, 20], [12, minPctForNode(leaf)]),
      children: [root, leaf],
    };
  }
  if (pane === "preview") {
    if (visible.includes("timeline")) return insertRelativeToTarget(root, "preview", "timeline", "top");
    if (visible.includes("blocks")) return insertRelativeToTarget(root, "preview", "blocks", "top");
    if (visible.includes("code")) return insertRelativeToTarget(root, "preview", "code", "top");
  }
  if (pane === "timeline") {
    if (visible.includes("preview")) return insertRelativeToTarget(root, "timeline", "preview", "bottom");
    if (visible.includes("blocks")) return insertRelativeToTarget(root, "timeline", "blocks", "top");
    if (visible.includes("code")) return insertRelativeToTarget(root, "timeline", "code", "top");
  }
  if (pane === "blocks") {
    if (visible.includes("code")) return insertRelativeToTarget(root, "blocks", "code", "left");
    if (visible.includes("timeline")) return insertRelativeToTarget(root, "blocks", "timeline", "bottom");
    if (visible.includes("preview")) return insertRelativeToTarget(root, "blocks", "preview", "bottom");
  }
  if (pane === "code") {
    if (visible.includes("blocks")) return insertRelativeToTarget(root, "code", "blocks", "right");
    if (visible.includes("timeline")) return insertRelativeToTarget(root, "code", "timeline", "bottom");
    if (visible.includes("preview")) return insertRelativeToTarget(root, "code", "preview", "bottom");
  }

  const leaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane };
  return {
    type: "split",
    id: makeDockId("split"),
    direction: "row",
    sizes: [50, 50],
    children: [root, leaf],
  };
}

export function detachTab(root: DockNode, pane: DockPaneId, direction: "right" | "bottom" = "right"): DockNode {
  const grp = findTabsGroupOfPane(root, pane);
  if (!grp || grp.panes.length < 2) return root;
  const sibling = grp.panes.find((p) => p !== pane);
  if (!sibling) return root;
  return movePane(root, pane, sibling, direction);
}

export function setActiveTabInGroup(root: DockNode, groupId: string, pane: DockPaneId): DockNode {
  if (root.type === "tabs") {
    if (root.id === groupId && root.panes.includes(pane)) {
      return { ...root, activePane: pane };
    }
    return root;
  }
  if (root.type === "split") {
    return { ...root, children: root.children.map((c) => setActiveTabInGroup(c, groupId, pane)) };
  }
  return root;
}

export function activatePaneInTabs(root: DockNode, pane: DockPaneId): DockNode {
  if (root.type === "tabs") {
    if (root.panes.includes(pane) && root.activePane !== pane) {
      return { ...root, activePane: pane };
    }
    return root;
  }
  if (root.type === "split") {
    return { ...root, children: root.children.map((c) => activatePaneInTabs(c, pane)) };
  }
  return root;
}

export function resizeSplit(
  root: DockNode,
  splitId: string,
  dividerIndex: number,
  nextFirstPct: number,
): DockNode {
  if (root.type !== "split") return root;
  if (root.id === splitId) {
    if (dividerIndex < 0 || dividerIndex >= root.children.length - 1) return root;
    const minA = minPctForNode(root.children[dividerIndex]);
    const minB = minPctForNode(root.children[dividerIndex + 1]);
    const pairSum = (root.sizes[dividerIndex] ?? 50) + (root.sizes[dividerIndex + 1] ?? 50);
    const clampedA = Math.max(minA, Math.min(pairSum - minB, nextFirstPct));
    const clampedB = pairSum - clampedA;
    const nextSizes = [...root.sizes];
    nextSizes[dividerIndex] = Math.round(clampedA * 100) / 100;
    nextSizes[dividerIndex + 1] = Math.round(clampedB * 100) / 100;
    return { ...root, sizes: nextSizes };
  }
  return {
    ...root,
    children: root.children.map((c) => resizeSplit(c, splitId, dividerIndex, nextFirstPct)),
  };
}

export function equalizeSplit(root: DockNode, splitId: string): DockNode {
  if (root.type !== "split") return root;
  if (root.id === splitId) {
    const equal = root.children.map(() => 100 / root.children.length);
    return { ...root, sizes: normalizeSizes(equal, root.children.map(minPctForNode)) };
  }
  return { ...root, children: root.children.map((c) => equalizeSplit(c, splitId)) };
}

export function validateDockTree(raw: unknown): DockNode | null {
  const seen = new Set<DockPaneId>();

  const walk = (node: unknown): DockNode | null => {
    if (!node || typeof node !== "object") return null;
    const n = node as Record<string, unknown>;
    const id = typeof n.id === "string" && n.id.length > 0 ? n.id : makeDockId("dn");

    if (n.type === "leaf") {
      if (!isValidPaneId(n.pane) || seen.has(n.pane)) return null;
      seen.add(n.pane);
      return { type: "leaf", id, pane: n.pane };
    }

    if (n.type === "tabs") {
      if (!Array.isArray(n.panes)) return null;
      const panes: DockPaneId[] = [];
      for (const p of n.panes) {
        if (isValidPaneId(p) && !seen.has(p)) {
          seen.add(p);
          panes.push(p);
        }
      }
      if (panes.length === 0) return null;
      if (panes.length === 1) return { type: "leaf", id, pane: panes[0] };
      const activePane = isValidPaneId(n.activePane) && panes.includes(n.activePane) ? n.activePane : panes[0];
      return { type: "tabs", id, panes, activePane };
    }

    if (n.type === "split") {
      const direction = n.direction === "row" || n.direction === "column" ? n.direction : null;
      if (!direction || !Array.isArray(n.children)) return null;
      const rawSizes = Array.isArray(n.sizes) ? n.sizes : [];
      const children: DockNode[] = [];
      const sizes: number[] = [];
      n.children.forEach((child, idx) => {
        const valid = walk(child);
        if (valid) {
          children.push(valid);
          const sv = Number(rawSizes[idx]);
          sizes.push(Number.isFinite(sv) && sv > 0 ? sv : 100 / Math.max(1, (n.children as unknown[]).length));
        }
      });
      if (children.length === 0) return null;
      if (children.length === 1) return children[0];
      return {
        type: "split",
        id,
        direction,
        sizes: normalizeSizes(sizes, children.map(minPctForNode)),
        children,
      };
    }

    return null;
  };

  return walk(raw);
}
