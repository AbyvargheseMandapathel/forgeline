import { describe, expect, it } from "vitest";
import type { Hunk } from "@/types";
import { intraLine, toSplitRows } from "./pairing";

const hunk = (lines: [string, string][]): Hunk => ({
  header: "@@", oldStart: 1, oldLines: 0, newStart: 1, newLines: 0,
  lines: lines.map(([kind, text]) => ({ kind: kind as "+" | "-" | " ", text, oldNo: 1, newNo: 1 })),
});

describe("diff pairing", () => {
  it("pairs deletions with additions", () => {
    const rows = toSplitRows(hunk([[" ", "a"], ["-", "x"], ["-", "y"], ["+", "X"], [" ", "b"]]));
    expect(rows.length).toBe(4);
    expect(rows[1].left?.line.text).toBe("x");
    expect(rows[1].right?.line.text).toBe("X");
    expect(rows[2].right).toBeNull();
  });
  it("marks the changed middle", () => {
    expect(intraLine("const a = 1;", "const a = 22;")).toEqual({ a: [10, 11], b: [10, 12] });
    expect(intraLine("same", "same")).toBeNull();
    expect(intraLine("abcdef", "uvwxyz")).toBeNull();
  });
});
