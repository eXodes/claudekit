import { describe, expect, it } from "vitest";
import type { Entry } from "../../src/lib/history/store";
import { fileLabel, filterEntries, relativeTime, shortPath, visibleFiles } from "../../src/lib/views/timeline";
import { truncate, valueText } from "../../src/lib/views/format";

const e = (id: string, ...paths: string[]): Entry => ({ id, ts: 0, source: "editor", files: paths.map((path) => ({ path, before: null, after: "h" })) });

describe("timeline helpers", () => {
  it("filters entries to those touching a file, keeping order", () => {
    const all = [e("3", "/a", "/b"), e("2", "/b"), e("1", "/a")];
    expect(filterEntries(all, "/a").map((x) => x.id)).toEqual(["3", "1"]);
    expect(filterEntries(all, undefined)).toBe(all);
    expect(filterEntries(all, "/nope")).toEqual([]);
  });

  it("shows only the matching files of an entry when filtered", () => {
    const x = e("1", "/a", "/b");
    expect(visibleFiles(x, "/b").map((f) => f.path)).toEqual(["/b"]);
    expect(visibleFiles(x)).toHaveLength(2);
  });

  it("formats relative time", () => {
    const now = 1_000_000_000_000;
    expect(relativeTime(now - 10_000, now)).toBe("just now");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(relativeTime(now - 30 * 3_600_000, now)).toBe("yesterday");
    expect(relativeTime(now - 4 * 86_400_000, now)).toBe("4 days ago");
    expect(relativeTime(now - 90 * 86_400_000, now)).toMatch(/\d{4}/);
    expect(relativeTime(now + 5_000, now)).toBe("just now");
  });

  it("shortens paths under home and labels key paths", () => {
    expect(shortPath("/Users/exo/.claude/settings.json", "/Users/exo")).toBe("~/.claude/settings.json");
    expect(shortPath("/Users/exo2/x", "/Users/exo")).toBe("/Users/exo2/x");
    expect(fileLabel({ path: "/Users/exo/.claude.json", keyPath: ["mcpServers", "a"] }, "/Users/exo")).toBe("~/.claude.json · mcpServers.a");
  });
});

describe("value formatting", () => {
  it("renders values as one-line text and truncates", () => {
    expect(valueText("sonnet")).toBe("sonnet");
    expect(valueText({ a: 1 })).toBe('{"a":1}');
    expect(valueText(undefined)).toBe("undefined");
    expect(truncate("a\n  b", 10)).toBe("a b");
    expect(truncate("abcdefghij", 5)).toBe("abcd…");
  });
});
