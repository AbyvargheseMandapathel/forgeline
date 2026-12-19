/** Subsequence fuzzy score (higher = better); null when `q` doesn't match. */
export function fuzzyScore(q: string, target: string): number | null {
  const query = q.trim().toLowerCase();
  if (!query) return 0;
  const t = target.toLowerCase();
  // Every whitespace-separated term must match, in any order.
  let total = 0;
  for (const term of query.split(/\s+/)) {
    const idx = t.indexOf(term);
    if (idx >= 0) {
      total += 20 + term.length * 2 - Math.min(idx, 15) + (idx === 0 || t[idx - 1] === " " ? 8 : 0);
      continue;
    }
    let qi = 0, run = 0, score = 0;
    for (let i = 0; i < t.length && qi < term.length; i++) {
      if (t[i] === term[qi]) { run++; score += 1 + run; qi++; } else run = 0;
    }
    if (qi < term.length) return null;
    total += score;
  }
  return total;
}
