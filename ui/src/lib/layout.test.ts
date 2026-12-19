import { describe, expect, it } from "vitest";
import { cyclePane, leaf, panes, prune, removePane, splitPane, type Pane } from "./layout";

const P = (id: string): Pane => ({ id, title: id, content: { kind: "terminal", terminalId: id } });

describe("layout", () => {
  it("splits and extends same-direction parents", () => {
    let t = splitPane(null, "", "row", P("a"));
    t = splitPane(t, "a", "row", P("b"));
    t = splitPane(t, "b", "row", P("c"));
    expect(t.type).toBe("split");
    if (t.type === "split") {
      expect(t.children.length).toBe(3);
      expect(t.sizes.reduce((x, y) => x + y, 0)).toBeCloseTo(1);
    }
    expect(panes(t).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("nests on direction change", () => {
    let t = splitPane(null, "", "row", P("a"));
    t = splitPane(t, "a", "col", P("b"));
    expect(t.type === "split" && t.dir).toBe("col");
    t = splitPane(t, "a", "row", P("c"));
    expect(panes(t).length).toBe(3);
  });

  it("removing collapses splits", () => {
    let t = splitPane(null, "", "row", P("a"));
    t = splitPane(t, "a", "row", P("b"));
    const r = removePane(t, "a");
    expect(r?.type).toBe("leaf");
    expect(removePane(leaf(P("x")), "x")).toBeNull();
  });

  it("inserts before", () => {
    let t = splitPane(null, "", "row", P("a"));
    t = splitPane(t, "a", "row", P("b"), true);
    expect(panes(t).map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("cycles and prunes", () => {
    let t = splitPane(null, "", "row", P("a"));
    t = splitPane(t, "a", "col", P("b"));
    expect(cyclePane(t, "a", 1)).toBe("b");
    expect(cyclePane(t, "a", -1)).toBe("b");
    const pr = prune(t, (p) => p.id !== "b");
    expect(pr && panes(pr).map((p) => p.id)).toEqual(["a"]);
  });
});
