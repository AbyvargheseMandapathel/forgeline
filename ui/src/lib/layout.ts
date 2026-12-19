// Pure pane-tree operations. A tab owns one tree; leaves hold panes, splits hold weighted children.

export type PaneContent =
  | { kind: "terminal"; terminalId: string }
  | { kind: "file"; path: string; line?: number }
  | { kind: "diff"; path: string; target: "unstaged" | "staged" | "branch"; untracked: boolean }
  | { kind: "browser"; url: string };

export interface Pane {
  id: string;
  title: string;
  content: PaneContent;
}

export type Node =
  | { type: "leaf"; pane: Pane }
  | { type: "split"; id: string; dir: "row" | "col"; sizes: number[]; children: Node[] };

export interface Tab {
  id: string;
  title: string;
  root: Node | null;
  activePaneId: string | null;
}

export type Dir = "row" | "col";

let counter = 0;
export const uid = (p = "n") => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const leaf = (pane: Pane): Node => ({ type: "leaf", pane });

export function panes(n: Node | null): Pane[] {
  if (!n) return [];
  return n.type === "leaf" ? [n.pane] : n.children.flatMap(panes);
}

export function findPane(n: Node | null, id: string): Pane | null {
  return panes(n).find((p) => p.id === id) ?? null;
}

function equalSizes(k: number): number[] {
  return Array.from({ length: k }, () => 1 / k);
}

/** Insert `pane` next to `targetId`, splitting in `dir`. Same-direction parents are extended rather than nested. */
export function splitPane(root: Node | null, targetId: string, dir: Dir, pane: Pane, before = false): Node {
  if (!root) return leaf(pane);
  const go = (n: Node): Node => {
    if (n.type === "leaf") {
      if (n.pane.id !== targetId) return n;
      const kids = before ? [leaf(pane), n] : [n, leaf(pane)];
      return { type: "split", id: uid("s"), dir, sizes: equalSizes(2), children: kids };
    }
    // extend a same-direction parent when the target is a direct child
    const idx = n.children.findIndex((c) => c.type === "leaf" && c.pane.id === targetId);
    if (idx >= 0 && n.dir === dir) {
      const children = [...n.children];
      children.splice(before ? idx : idx + 1, 0, leaf(pane));
      const share = 1 / children.length;
      const sizes = children.map((_, i) => (i === (before ? idx : idx + 1) ? share : (n.sizes[i - (i > (before ? idx : idx + 1) ? 1 : 0)] ?? share) * (1 - share)));
      return { ...n, children, sizes: normalize(sizes) };
    }
    return { ...n, children: n.children.map(go) };
  };
  return go(root);
}

export function normalize(sizes: number[]): number[] {
  const sum = sizes.reduce((a, b) => a + b, 0) || 1;
  return sizes.map((s) => s / sum);
}

/** Remove a pane; collapses single-child splits. Returns null when the tree becomes empty. */
export function removePane(root: Node | null, id: string): Node | null {
  if (!root) return null;
  const go = (n: Node): Node | null => {
    if (n.type === "leaf") return n.pane.id === id ? null : n;
    const kept: { node: Node; size: number }[] = [];
    n.children.forEach((c, i) => {
      const r = go(c);
      if (r) kept.push({ node: r, size: n.sizes[i] ?? 1 / n.children.length });
    });
    if (kept.length === 0) return null;
    if (kept.length === 1) return kept[0].node;
    return { ...n, children: kept.map((k) => k.node), sizes: normalize(kept.map((k) => k.size)) };
  };
  return go(root);
}

export function setSizes(root: Node | null, splitId: string, sizes: number[]): Node | null {
  if (!root) return root;
  const go = (n: Node): Node => {
    if (n.type === "leaf") return n;
    if (n.id === splitId) return { ...n, sizes: normalize(sizes) };
    return { ...n, children: n.children.map(go) };
  };
  return go(root);
}

export function updatePane(root: Node | null, id: string, patch: Partial<Pane>): Node | null {
  if (!root) return root;
  const go = (n: Node): Node => {
    if (n.type === "leaf") return n.pane.id === id ? { ...n, pane: { ...n.pane, ...patch } } : n;
    return { ...n, children: n.children.map(go) };
  };
  return go(root);
}

/** Next/previous pane in reading order, wrapping around. */
export function cyclePane(root: Node | null, current: string | null, delta: 1 | -1): string | null {
  const list = panes(root);
  if (list.length === 0) return null;
  const i = list.findIndex((p) => p.id === current);
  return list[(i + delta + list.length) % list.length].id ?? null;
}

export function firstPane(root: Node | null): Pane | null {
  return panes(root)[0] ?? null;
}

/** Tidy a persisted tree: drop panes whose terminals are gone (`alive` check) and fix sizes. */
export function prune(root: Node | null, keep: (p: Pane) => boolean): Node | null {
  if (!root) return null;
  const go = (n: Node): Node | null => {
    if (n.type === "leaf") return keep(n.pane) ? n : null;
    const kids = n.children.map((c, i) => ({ c: go(c), s: n.sizes[i] ?? 1 })).filter((x): x is { c: Node; s: number } => x.c !== null);
    if (kids.length === 0) return null;
    if (kids.length === 1) return kids[0].c;
    return { ...n, children: kids.map((k) => k.c), sizes: normalize(kids.map((k) => k.s)) };
  };
  return go(root);
}
