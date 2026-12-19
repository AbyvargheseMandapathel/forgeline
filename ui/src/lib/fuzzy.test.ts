import { describe, expect, it } from "vitest";
import { fuzzyScore } from "./fuzzy";

describe("fuzzyScore", () => {
  it("matches subsequences and rejects misses", () => {
    expect(fuzzyScore("nws", "New workspace")).not.toBeNull();
    expect(fuzzyScore("zzz", "New workspace")).toBeNull();
    expect(fuzzyScore("", "anything")).toBe(0);
  });
  it("prefers substring/prefix hits", () => {
    expect(fuzzyScore("new", "New workspace")!).toBeGreaterThan(fuzzyScore("nwk", "New workspace")!);
  });
  it("requires every term", () => {
    expect(fuzzyScore("split right", "Split right")).not.toBeNull();
    expect(fuzzyScore("split left", "Split right")).toBeNull();
  });
});
