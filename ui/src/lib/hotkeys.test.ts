import { describe, expect, it } from "vitest";
import { buildMap, conflicts, displayChord, HOTKEYS, normalizeChord } from "./hotkeys";

describe("hotkeys", () => {
  it("normalizes", () => {
    expect(normalizeChord("Shift+Ctrl+P")).toBe("ctrl+shift+p");
    expect(normalizeChord("Cmd+ArrowUp")).toBe("ctrl+up");
  });
  it("defaults have no conflicts", () => {
    expect(conflicts({})).toEqual({});
    expect(new Set(HOTKEYS.map((h) => h.id)).size).toBe(HOTKEYS.length);
  });
  it("overrides apply and conflict-detect", () => {
    const m = buildMap({ palette: "ctrl+shift+x" });
    expect(m.get("ctrl+shift+x")).toBe("palette");
    expect(m.get("ctrl+shift+p")).toBeUndefined();
    expect(Object.keys(conflicts({ palette: "ctrl+p" }))).toContain("ctrl+p");
  });
  it("display", () => {
    expect(displayChord("ctrl+shift+p")).toEqual(["Ctrl", "Shift", "P"]);
  });
});
