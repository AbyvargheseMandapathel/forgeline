import { describe, expect, it } from "vitest";
import { basename, formatBytes, parseGithubRepo, relativeTime, slugify } from "./format";

describe("format", () => {
  it("relative time", () => {
    const now = 1_000_000_000;
    expect(relativeTime(now - 10_000, now)).toBe("just now");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5m ago");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3h ago");
    expect(relativeTime(now - 2 * 86_400_000, now)).toBe("2d ago");
  });
  it("bytes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
  it("paths + slugs + repos", () => {
    expect(basename("C:\\a\\b\\c.txt")).toBe("c.txt");
    expect(slugify("Fix: the Bug!")).toBe("fix-the-bug");
    expect(parseGithubRepo("git@github.com:foo/bar.git")).toEqual({ owner: "foo", repo: "bar" });
    expect(parseGithubRepo("https://github.com/a/b")).toEqual({ owner: "a", repo: "b" });
    expect(parseGithubRepo(null)).toBeNull();
  });
});
