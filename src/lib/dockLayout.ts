import type { SilkIconName } from "../components/SilkIcon";

export type DockPaneId =
  | "sidebar"
  | "preview"
  | "timeline"
  | "blocks"
  | "code"
  | "inspector"
  | "console";

export type AssetDockPaneId =
  | "asset_list"
  | "asset_stage"
  | "asset_inspector"
  | "asset_code";

export type DockDropZone = "left" | "right" | "top" | "bottom" | "tab" | "swap";

export type DockNode<P extends string = DockPaneId> =
  | { type: "leaf"; id: string; pane: P }
  | { type: "tabs"; id: string; panes: P[]; activePane: P }
  | { type: "split"; id: string; direction: "row" | "column"; sizes: number[]; children: DockNode<P>[] };

export const ALL_DOCK_PANES: DockPaneId[] = [
  "sidebar",
  "preview",
  "timeline",
  "blocks",
  "code",
  "inspector",
  "console",
];

export const ALL_ASSET_DOCK_PANES: AssetDockPaneId[] = [
  "asset_list",
  "asset_stage",
  "asset_inspector",
  "asset_code",
];

export const VALID_ASSET_PANE_SET: ReadonlySet<string> = new Set<string>(ALL_ASSET_DOCK_PANES);

export interface DockPaneMeta<P extends string = DockPaneId> {
  id: P;
  title: string;
  shortTitle: string;
  icon: SilkIconName;
  minPct: number;
  hints: string;
}

export const PANE_META: Record<DockPaneId, DockPaneMeta<DockPaneId>> = {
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
    title: "장면 미리보기",
    shortTitle: "미리보기",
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
    title: "코드 편집기",
    shortTitle: "코드",
    icon: "page_code",
    minPct: 12,
    hints: "Ctrl+F 찾기 · Ctrl+/ 주석 · Alt+↑/↓ 줄 이동 · Ctrl+M Tab모드 · Esc 나가기",
  },
  inspector: {
    id: "inspector",
    title: "속성",
    shortTitle: "속성",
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

export const ASSET_PANE_META: Record<AssetDockPaneId, DockPaneMeta<AssetDockPaneId>> = {
  asset_list: {
    id: "asset_list",
    title: "에셋 목록",
    shortTitle: "목록",
    icon: "folder",
    hints: "Ctrl+B 열기/닫기 · 항목 클릭하여 편집 · 폴더로 드래그 이동",
    minPct: 14,
  },
  asset_stage: {
    id: "asset_stage",
    title: "에셋 작업대",
    shortTitle: "작업대",
    icon: "images",
    hints: "GUI 미리보기 · 이미지/오디오 작업대 · 제목 더블클릭 최대화",
    minPct: 24,
  },
  asset_inspector: {
    id: "asset_inspector",
    title: "에셋 속성",
    shortTitle: "속성",
    icon: "wrench",
    hints: "Ctrl+Alt+B 열기/닫기 · 선택 항목 속성·효과 편집",
    minPct: 18,
  },
  asset_code: {
    id: "asset_code",
    title: "GUI 코드",
    shortTitle: "코드",
    icon: "page_code",
    hints: "CSS · 생성 gui.rpy · 추가 styles.rpy 실시간 보기/편집",
    minPct: 18,
  },
};

const VALID_PANE_SET: ReadonlySet<string> = new Set<string>(ALL_DOCK_PANES);

let seq = 1;
export function makeDockId(prefix = "dn"): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}`;
}

export function isValidPaneId(raw: unknown): raw is DockPaneId {
  return typeof raw === "string" && VALID_PANE_SET.has(raw);
}

export function cloneDockTree<P extends string = DockPaneId>(node: DockNode<P>): DockNode<P> {
  if (node.type === "leaf") return { ...node };
  if (node.type === "tabs") return { ...node, panes: [...node.panes] };
  return {
    ...node,
    sizes: [...node.sizes],
    children: node.children.map(cloneDockTree),
  };
}

export function listVisiblePanes<P extends string = DockPaneId>(root: DockNode<P>): P[] {
  if (root.type === "leaf") return [root.pane];
  if (root.type === "tabs") return [...root.panes];
  return root.children.flatMap(listVisiblePanes);
}

export function hasPane<P extends string = DockPaneId>(root: DockNode<P>, pane: P): boolean {
  return listVisiblePanes(root).includes(pane);
}

export function minPctForNodeWith<P extends string>(
  node: DockNode<P>,
  meta: Record<P, DockPaneMeta<P>>,
): number {
  if (node.type === "leaf") return meta[node.pane]?.minPct ?? 12;
  if (node.type === "tabs") return 12;
  return 12;
}

export function minPctForNode(node: DockNode<DockPaneId>): number {
  return minPctForNodeWith(node, PANE_META);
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

function findTabsGroupOfPane<P extends string>(
  root: DockNode<P>,
  pane: P,
): { id: string; panes: P[] } | null {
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

export function removePane<P extends string = DockPaneId>(
  root: DockNode<P>,
  pane: P,
  meta?: Record<P, DockPaneMeta<P>>,
): DockNode<P> | null {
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
  const nextChildren: DockNode<P>[] = [];
  const nextSizes: number[] = [];
  let changed = false;

  root.children.forEach((child, idx) => {
    const updated = removePane(child, pane, meta);
    if (updated !== child) changed = true;
    if (updated) {
      nextChildren.push(updated);
      nextSizes.push(root.sizes[idx] ?? 100 / root.children.length);
    }
  });

  if (!changed) return root;
  if (nextChildren.length === 0) return null;
  if (nextChildren.length === 1) return nextChildren[0];
  const minPcts = nextChildren.map((c) =>
    meta ? minPctForNodeWith(c, meta) : minPctForNode(c as unknown as DockNode<DockPaneId>),
  );
  return {
    ...root,
    children: nextChildren,
    sizes: normalizeAround(nextSizes, minPcts, keptBesideCode(nextChildren, pane)),
  };
}

export function swapPanes<P extends string = DockPaneId>(
  root: DockNode<P>,
  a: P,
  b: P,
): DockNode<P> {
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

function insertRelativeToTarget<P extends string>(
  node: DockNode<P>,
  source: P,
  target: P,
  zone: Exclude<DockDropZone, "swap">,
  meta?: Record<P, DockPaneMeta<P>>,
): DockNode<P> {
  const getMin = (n: DockNode<P>) =>
    meta ? minPctForNodeWith(n, meta) : minPctForNode(n as unknown as DockNode<DockPaneId>);

  if (node.type === "leaf") {
    if (node.pane !== target) return node;
    if (zone === "tab") {
      return { type: "tabs", id: makeDockId("tabs"), panes: [node.pane, source], activePane: source };
    }
    const sourceLeaf: DockNode<P> = { type: "leaf", id: makeDockId("leaf"), pane: source };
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
      sizes: normalizeSizes(sizes, children.map(getMin)),
      children,
    };
  }
  if (node.type === "tabs") {
    if (!node.panes.includes(target)) return node;
    if (zone === "tab") {
      if (node.panes.includes(source)) return { ...node, activePane: source };
      return { ...node, panes: [...node.panes, source], activePane: source };
    }
    const sourceLeaf: DockNode<P> = { type: "leaf", id: makeDockId("leaf"), pane: source };
    const direction = zone === "left" || zone === "right" ? "row" : "column";
    const before = zone === "left" || zone === "top";
    const children = before ? [sourceLeaf, node] : [node, sourceLeaf];
    return {
      type: "split",
      id: makeDockId("split"),
      direction,
      sizes: normalizeSizes([50, 50], children.map(getMin)),
      children,
    };
  }
  return {
    ...node,
    children: node.children.map((c) => insertRelativeToTarget(c, source, target, zone, meta)),
  };
}

export function movePane<P extends string = DockPaneId>(
  root: DockNode<P>,
  source: P,
  target: P,
  zone: DockDropZone,
  meta?: Record<P, DockPaneMeta<P>>,
): DockNode<P> {
  if (source === target) return root;
  if (zone === "swap") {
    return swapPanes(root, source, target);
  }
  const sourceGroup = findTabsGroupOfPane(root, source);
  const targetGroup = findTabsGroupOfPane(root, target);
  if (zone === "tab" && sourceGroup && targetGroup && sourceGroup.id === targetGroup.id) {
    return setActiveTabInGroup(root, sourceGroup.id, source);
  }

  const withoutSource = removePane(root, source, meta);
  if (!withoutSource) {
    return { type: "leaf", id: makeDockId("leaf"), pane: source };
  }
  if (!hasPane(withoutSource, target)) {
    return root;
  }
  return insertRelativeToTarget(withoutSource, source, target, zone, meta);
}

type SplitNode<P extends string> = Extract<DockNode<P>, { type: "split" }>;

/** Splits from the root down to the node holding `pane`, each with the child index on that path. */
function splitPathTo<P extends string>(root: DockNode<P>, pane: P): { split: SplitNode<P>; index: number }[] {
  if (root.type !== "split") return [];
  const index = root.children.findIndex((c) => hasPane(c, pane));
  if (index < 0) return [];
  return [{ split: root, index }, ...splitPathTo(root.children[index], pane)];
}

function replaceNode<P extends string>(root: DockNode<P>, target: DockNode<P>, next: DockNode<P>): DockNode<P> {
  if (root === target) return next;
  if (root.type !== "split") return root;
  return { ...root, children: root.children.map((c) => replaceNode(c, target, next)) };
}

/** The code pane shares only the stage's and inspector's width: a narrower asset list is unusable. */
function keptBesideCode<P extends string>(children: DockNode<P>[], pane: P): number {
  return pane === "asset_code" ? children.findIndex((c) => c.type === "leaf" && c.pane === "asset_list") : -1;
}

/** normalizeSizes that leaves the child at `keep` as it is when the others fit in the remaining width. */
function normalizeAround(sizes: number[], minPcts: number[], keep: number): number[] {
  if (keep < 0 || sizes.length < 2) return normalizeSizes(sizes, minPcts);
  const room = 100 - sizes[keep];
  const others = normalizeSizes(
    sizes.filter((_, i) => i !== keep),
    minPcts.filter((_, i) => i !== keep).map((m) => (m * 100) / room),
  ).map((v) => (v * room) / 100);
  others.splice(keep, 0, sizes[keep]);
  return normalizeSizes(others, minPcts);
}

/** Insert `pane` as a sibling in `split`, giving it `pct` and shrinking the others in proportion. */
function insertIntoSplit<P extends string>(
  root: DockNode<P>,
  split: SplitNode<P>,
  index: number,
  pane: P,
  pct: number,
  meta: Record<P, DockPaneMeta<P>>,
): DockNode<P> {
  const children = [...split.children];
  children.splice(index, 0, { type: "leaf", id: makeDockId("leaf"), pane });
  const keep = keptBesideCode(split.children, pane);
  const kept = split.sizes[keep] ?? 0;
  const sizes = split.sizes.map((s, i) => (i === keep ? s : (s * (100 - kept - pct)) / (100 - kept)));
  sizes.splice(index, 0, pct);
  return replaceNode(root, split, {
    ...split,
    children,
    sizes: normalizeAround(sizes, children.map((c) => minPctForNodeWith(c, meta)), keptBesideCode(children, pane)),
  });
}

/** Put `pane` beside the node holding `target`: a sibling when its parent already runs that way, else a new split. */
function insertBeside<P extends string>(
  root: DockNode<P>,
  pane: P,
  target: P,
  direction: "row" | "column",
  before: boolean,
  pct: number,
  meta: Record<P, DockPaneMeta<P>>,
): DockNode<P> {
  const parent = splitPathTo(root, target).at(-1);
  if (parent && parent.split.direction === direction) {
    return insertIntoSplit(root, parent.split, parent.index + (before ? 0 : 1), pane, pct, meta);
  }
  const node = parent ? parent.split.children[parent.index] : root;
  const leaf: DockNode<P> = { type: "leaf", id: makeDockId("leaf"), pane };
  const children = before ? [leaf, node] : [node, leaf];
  return replaceNode(root, node, {
    type: "split",
    id: makeDockId("split"),
    direction,
    sizes: normalizeSizes(
      before ? [pct, 100 - pct] : [100 - pct, pct],
      children.map((c) => minPctForNodeWith(c, meta)),
    ),
    children,
  });
}

/** Preview and timeline are stacked. A large slot is divided between the two (stage layouts);
 *  otherwise the pane joins the column so neither ends up as a sliver. */
function addStagePane(root: DockNode, pane: "preview" | "timeline", mate: "preview" | "timeline"): DockNode {
  const before = pane === "preview";
  const parent = splitPathTo(root, mate).at(-1);
  const slotPct = parent?.split.direction === "column" ? parent.split.sizes[parent.index] : 100;
  if (slotPct >= 45) return insertRelativeToTarget(root, pane, mate, before ? "top" : "bottom");
  return insertBeside(root, pane, mate, "column", before, before ? 30 : 12, PANE_META);
}

/** blocks/code when neither is visible: find where the presets keep the editor area. */
function addEditorPane(root: DockNode, pane: "blocks" | "code", stage: "preview" | "timeline"): DockNode {
  const path = splitPathTo(root, stage);
  // Side panes under a stage that is its own preview/timeline stack (director)
  const outer = path.find((p) => p.split.direction === "column" && p.split.children[p.index].type === "split");
  if (outer) {
    const below = outer.split.children.find(
      (c, i) => i !== outer.index && (hasPane(c, "sidebar") || hasPane(c, "inspector")),
    );
    if (below?.type === "split" && below.direction === "row") {
      const sideIdx = below.children.findIndex((c) => hasPane(c, "sidebar"));
      return insertIntoSplit(root, below, sideIdx + 1, pane, 48, PANE_META);
    }
    if (below) {
      const isSidebar = hasPane(below, "sidebar");
      return insertBeside(root, pane, isSidebar ? "sidebar" : "inspector", "row", !isSidebar, 62, PANE_META);
    }
  }
  const parent = path.at(-1);
  if (parent?.split.direction === "column") {
    // Column that ends with the inspector sits beside the editor (coder)
    if (hasPane(parent.split, "inspector")) {
      const row = path.at(-2);
      if (row?.split.direction === "row") {
        return insertIntoSplit(root, row.split, row.index, pane, 53, PANE_META);
      }
      const leaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane };
      return replaceNode(root, parent.split, {
        type: "split",
        id: makeDockId("split"),
        direction: "row",
        sizes: [64, 36],
        children: [leaf, parent.split],
      });
    }
    const last = parent.split.children.length;
    return insertIntoSplit(root, parent.split, last, pane, 58, PANE_META);
  }
  return insertBeside(root, pane, stage, "column", false, stage === "timeline" ? 78 : 58, PANE_META);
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
  if (pane === "sidebar" || pane === "inspector") {
    const isSidebar = pane === "sidebar";
    if (!isSidebar) {
      // A preview/timeline-only column beside the editor keeps the inspector at its foot (coder)
      const path = splitPathTo(root, visible.includes("preview") ? "preview" : "timeline");
      const column = path.at(-1)?.split;
      const row = path.at(-2)?.split;
      if (
        column?.direction === "column" &&
        listVisiblePanes(column).every((p) => p === "preview" || p === "timeline") &&
        row?.direction === "row" &&
        row.children.some((c) => c !== column && (hasPane(c, "code") || hasPane(c, "blocks")))
      ) {
        return insertIntoSplit(root, column, column.children.length, pane, 56, PANE_META);
      }
    }
    // Join the row that holds the opposite side pane, or the root row
    const mateRow = splitPathTo(root, isSidebar ? "inspector" : "sidebar").at(-1)?.split;
    const row = mateRow?.direction === "row" ? mateRow : root;
    const pct = isSidebar ? 18 : 22;
    if (row.type === "split" && row.direction === "row") {
      return insertIntoSplit(root, row, isSidebar ? 0 : row.children.length, pane, pct, PANE_META);
    }
    const leaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane };
    const children = isSidebar ? [leaf, root] : [root, leaf];
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "row",
      sizes: normalizeSizes(isSidebar ? [pct, 100 - pct] : [100 - pct, pct], children.map(minPctForNode)),
      children,
    };
  }
  if (pane === "preview") {
    if (visible.includes("timeline")) return addStagePane(root, "preview", "timeline");
    if (visible.includes("blocks")) return insertRelativeToTarget(root, "preview", "blocks", "top");
    if (visible.includes("code")) return insertRelativeToTarget(root, "preview", "code", "top");
  }
  if (pane === "timeline") {
    if (visible.includes("preview")) return addStagePane(root, "timeline", "preview");
    if (visible.includes("blocks")) return insertRelativeToTarget(root, "timeline", "blocks", "top");
    if (visible.includes("code")) return insertRelativeToTarget(root, "timeline", "code", "top");
  }
  if (pane === "blocks" || pane === "code") {
    const mate = pane === "blocks" ? "code" : "blocks";
    if (visible.includes(mate)) {
      const parent = splitPathTo(root, mate).at(-1);
      const node = parent ? parent.split.children[parent.index] : root;
      const leaf: DockNode = { type: "leaf", id: makeDockId("leaf"), pane };
      return replaceNode(root, node, {
        type: "split",
        id: makeDockId("split"),
        direction: "row",
        sizes: [43, 57],
        children: pane === "blocks" ? [leaf, node] : [node, leaf],
      });
    }
    if (visible.includes("timeline")) return addEditorPane(root, pane, "timeline");
    if (visible.includes("preview")) return addEditorPane(root, pane, "preview");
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

export function addAssetPane(
  root: DockNode<AssetDockPaneId>,
  pane: AssetDockPaneId,
): DockNode<AssetDockPaneId> {
  if (hasPane(root, pane)) return activatePaneInTabs(root, pane);
  const visible = listVisiblePanes(root);
  const meta = ASSET_PANE_META;
  const beside = (target: AssetDockPaneId, before: boolean, pct: number) =>
    insertBeside(root, pane, target, "row", before, pct, meta);

  if (pane === "asset_list") {
    const leaf: DockNode<AssetDockPaneId> = { type: "leaf", id: makeDockId("leaf"), pane };
    if (root.type === "split" && root.direction === "row") {
      const scaled = root.sizes.map((s) => s * 0.8);
      const children = [leaf, ...root.children];
      return {
        ...root,
        children,
        sizes: normalizeSizes([20, ...scaled], children.map((c) => minPctForNodeWith(c, meta))),
      };
    }
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "row",
      sizes: normalizeSizes([22, 78], [minPctForNodeWith(leaf, meta), minPctForNodeWith(root, meta)]),
      children: [leaf, root],
    };
  }
  if (pane === "asset_inspector") {
    if (visible.includes("asset_stage")) {
      return beside("asset_stage", false, 28);
    }
    const leaf: DockNode<AssetDockPaneId> = { type: "leaf", id: makeDockId("leaf"), pane };
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "row",
      sizes: normalizeSizes([70, 30], [minPctForNodeWith(root, meta), minPctForNodeWith(leaf, meta)]),
      children: [root, leaf],
    };
  }
  if (pane === "asset_code") {
    if (visible.includes("asset_inspector")) {
      return beside("asset_inspector", false, 28);
    }
    if (visible.includes("asset_stage")) {
      return beside("asset_stage", false, 32);
    }
    const leaf: DockNode<AssetDockPaneId> = { type: "leaf", id: makeDockId("leaf"), pane };
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "row",
      sizes: normalizeSizes([68, 32], [minPctForNodeWith(root, meta), minPctForNodeWith(leaf, meta)]),
      children: [root, leaf],
    };
  }
  if (pane === "asset_stage") {
    if (visible.includes("asset_inspector")) {
      return beside("asset_inspector", true, 56);
    }
    if (visible.includes("asset_list")) {
      return beside("asset_list", false, 65);
    }
    const leaf: DockNode<AssetDockPaneId> = { type: "leaf", id: makeDockId("leaf"), pane };
    return {
      type: "split",
      id: makeDockId("split"),
      direction: "row",
      sizes: normalizeSizes([65, 35], [minPctForNodeWith(leaf, meta), minPctForNodeWith(root, meta)]),
      children: [leaf, root],
    };
  }

  const leaf: DockNode<AssetDockPaneId> = { type: "leaf", id: makeDockId("leaf"), pane };
  return {
    type: "split",
    id: makeDockId("split"),
    direction: "row",
    sizes: [50, 50],
    children: [root, leaf],
  };
}

export function detachTab<P extends string = DockPaneId>(
  root: DockNode<P>,
  pane: P,
  direction: "right" | "bottom" = "right",
  meta?: Record<P, DockPaneMeta<P>>,
): DockNode<P> {
  const grp = findTabsGroupOfPane(root, pane);
  if (!grp || grp.panes.length < 2) return root;
  const sibling = grp.panes.find((p) => p !== pane);
  if (!sibling) return root;
  return movePane(root, pane, sibling, direction, meta);
}

export function setActiveTabInGroup<P extends string = DockPaneId>(
  root: DockNode<P>,
  groupId: string,
  pane: P,
): DockNode<P> {
  if (root.type === "tabs") {
    if (root.id === groupId && root.panes.includes(pane) && root.activePane !== pane) {
      return { ...root, activePane: pane };
    }
    return root;
  }
  if (root.type === "split") {
    const children = root.children.map((c) => setActiveTabInGroup(c, groupId, pane));
    return children.every((c, i) => c === root.children[i]) ? root : { ...root, children };
  }
  return root;
}

export function activatePaneInTabs<P extends string = DockPaneId>(
  root: DockNode<P>,
  pane: P,
): DockNode<P> {
  if (root.type === "tabs") {
    if (root.panes.includes(pane) && root.activePane !== pane) {
      return { ...root, activePane: pane };
    }
    return root;
  }
  if (root.type === "split") {
    const children = root.children.map((c) => activatePaneInTabs(c, pane));
    return children.every((c, i) => c === root.children[i]) ? root : { ...root, children };
  }
  return root;
}

export function resizeSplitWith<P extends string>(
  root: DockNode<P>,
  splitId: string,
  dividerIndex: number,
  nextFirstPct: number,
  meta: Record<P, DockPaneMeta<P>>,
): DockNode<P> {
  if (root.type !== "split") return root;
  if (root.id === splitId) {
    if (dividerIndex < 0 || dividerIndex >= root.children.length - 1) return root;
    const minA = minPctForNodeWith(root.children[dividerIndex], meta);
    const minB = minPctForNodeWith(root.children[dividerIndex + 1], meta);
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
    children: root.children.map((c) => resizeSplitWith(c, splitId, dividerIndex, nextFirstPct, meta)),
  };
}

export function resizeSplit(
  root: DockNode<DockPaneId>,
  splitId: string,
  dividerIndex: number,
  nextFirstPct: number,
): DockNode<DockPaneId> {
  return resizeSplitWith(root, splitId, dividerIndex, nextFirstPct, PANE_META);
}

export function equalizeSplitWith<P extends string>(
  root: DockNode<P>,
  splitId: string,
  meta: Record<P, DockPaneMeta<P>>,
): DockNode<P> {
  if (root.type !== "split") return root;
  if (root.id === splitId) {
    const equal = root.children.map(() => 100 / root.children.length);
    return { ...root, sizes: normalizeSizes(equal, root.children.map((c) => minPctForNodeWith(c, meta))) };
  }
  return { ...root, children: root.children.map((c) => equalizeSplitWith(c, splitId, meta)) };
}

export function equalizeSplit(root: DockNode<DockPaneId>, splitId: string): DockNode<DockPaneId> {
  return equalizeSplitWith(root, splitId, PANE_META);
}

export function validateDockTreeWith<P extends string>(
  raw: unknown,
  validPanes: ReadonlySet<string>,
  meta: Record<P, DockPaneMeta<P>>,
): DockNode<P> | null {
  const seen = new Set<P>();
  const isAllowed = (v: unknown): v is P => typeof v === "string" && validPanes.has(v);

  const walk = (node: unknown): DockNode<P> | null => {
    if (!node || typeof node !== "object") return null;
    const n = node as Record<string, unknown>;
    const id = typeof n.id === "string" && n.id.length > 0 ? n.id : makeDockId("dn");

    if (n.type === "leaf") {
      if (!isAllowed(n.pane) || seen.has(n.pane)) return null;
      seen.add(n.pane);
      return { type: "leaf", id, pane: n.pane };
    }

    if (n.type === "tabs") {
      if (!Array.isArray(n.panes)) return null;
      const panes: P[] = [];
      for (const p of n.panes) {
        if (isAllowed(p) && !seen.has(p)) {
          seen.add(p);
          panes.push(p);
        }
      }
      if (panes.length === 0) return null;
      if (panes.length === 1) return { type: "leaf", id, pane: panes[0] };
      const activePane = isAllowed(n.activePane) && panes.includes(n.activePane) ? n.activePane : panes[0];
      return { type: "tabs", id, panes, activePane };
    }

    if (n.type === "split") {
      const direction = n.direction === "row" || n.direction === "column" ? n.direction : null;
      if (!direction || !Array.isArray(n.children)) return null;
      const rawSizes = Array.isArray(n.sizes) ? n.sizes : [];
      const children: DockNode<P>[] = [];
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
        sizes: normalizeSizes(sizes, children.map((c) => minPctForNodeWith(c, meta))),
        children,
      };
    }

    return null;
  };

  return walk(raw);
}

export function validateDockTree(raw: unknown): DockNode<DockPaneId> | null {
  return validateDockTreeWith<DockPaneId>(raw, VALID_PANE_SET, PANE_META);
}
