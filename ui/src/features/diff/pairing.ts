import type { DiffLine, Hunk } from "@/types";

export interface Cell {
  line: DiffLine;
  /** Index into the hunk's `lines`, used for line-level staging. */
  idx: number;
  /** Intra-line changed range [start, end) for highlighting. */
  mark?: [number, number];
}

export interface SplitRow {
  left: Cell | null;
  right: Cell | null;
}

/** Longest common prefix/suffix trim -> the changed middle of two lines. */
export function intraLine(a: string, b: string): { a: [number, number]; b: [number, number] } | null {
  if (a === b) return null;
  let p = 0;
  const max = Math.min(a.length, b.length);
  while (p < max && a[p] === b[p]) p++;
  let s = 0;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  // Skip highlighting when almost everything changed; it just adds noise.
  if (p + s < Math.min(a.length, b.length) * 0.25) return null;
  return { a: [p, a.length - s], b: [p, b.length - s] };
}

/** Pair deletions with additions side by side. */
export function toSplitRows(h: Hunk): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < h.lines.length) {
    const l = h.lines[i];
    if (l.kind === " ") {
      rows.push({ left: { line: l, idx: i }, right: { line: l, idx: i } });
      i++;
    } else if (l.kind === "\\") {
      rows.push({ left: { line: l, idx: i }, right: { line: l, idx: i } });
      i++;
    } else {
      const dels: Cell[] = [];
      const adds: Cell[] = [];
      while (i < h.lines.length && h.lines[i].kind === "-") dels.push({ line: h.lines[i], idx: i++ });
      while (i < h.lines.length && h.lines[i].kind === "+") adds.push({ line: h.lines[i], idx: i++ });
      const n = Math.max(dels.length, adds.length);
      for (let k = 0; k < n; k++) {
        const d = dels[k] ?? null;
        const a = adds[k] ?? null;
        if (d && a) {
          const m = intraLine(d.line.text, a.line.text);
          if (m) {
            d.mark = m.a;
            a.mark = m.b;
          }
        }
        rows.push({ left: d, right: a });
      }
    }
  }
  return rows;
}

/** Unified rows with intra-line marks applied to paired -/+ runs. */
export function toUnifiedCells(h: Hunk): Cell[] {
  const cells: Cell[] = h.lines.map((line, idx) => ({ line, idx }));
  let i = 0;
  while (i < cells.length) {
    if (cells[i].line.kind === "-") {
      const ds = i;
      while (i < cells.length && cells[i].line.kind === "-") i++;
      const as = i;
      while (i < cells.length && cells[i].line.kind === "+") i++;
      const n = Math.min(as - ds, i - as);
      for (let k = 0; k < n; k++) {
        const m = intraLine(cells[ds + k].line.text, cells[as + k].line.text);
        if (m) {
          cells[ds + k].mark = m.a;
          cells[as + k].mark = m.b;
        }
      }
    } else i++;
  }
  return cells;
}
