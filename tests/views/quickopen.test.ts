import { describe, expect, it } from "vitest";
import { quickResults } from "../../src/lib/views/quickopen";
import { PAGES } from "../../src/lib/router.svelte";
import type { Item } from "../../src/lib/scan/model";

let n = 0;
const item = (o: Partial<Item> & Pick<Item, "name">): Item =>
  ({ id: `i${n++}`, kind: "setting", layer: "global", file: "/f", value: null, readonly: false, ...o });
const items = [item({ name: "model" }), item({ name: "github", kind: "mcp", file: "/x/.mcp.json" })];

describe("quickResults", () => {
  it("empty query lists pages only", () => {
    const r = quickResults(items, "  ");
    expect(r).toHaveLength(6);
    expect(r.every((x) => x.kind === "page")).toBe(true);
    expect(r.map((x) => x.kind === "page" && x.page)).toEqual([...PAGES]);
    expect(r.map((x) => x.label)).toEqual(["Home", "Map", "Effective", "Timeline", "Ask Claude", "Preferences"]);
  });

  it("matches pages and items case-insensitively", () => {
    const r = quickResults(items, "MAP");
    expect(r[0]).toEqual({ kind: "page", page: "map", label: "Map" });
    expect(quickResults(items, "GitHub")).toEqual([
      { kind: "item", id: items[1].id, label: "github", detail: "mcp · /x/.mcp.json" },
    ]);
  });

  it("name matches rank before file matches", () => {
    const a = item({ name: "other", file: "/x/github.json" });
    const b = item({ name: "github" });
    const r = quickResults([a, b], "github");
    expect(r.map((x) => x.kind === "item" && x.id)).toEqual([b.id, a.id]);
  });

  it("caps results", () => {
    const many = Array.from({ length: 50 }, (_, i) => item({ name: `s${i + 1}` }));
    expect(quickResults(many, "s", 30)).toHaveLength(30);
  });

  it("no match", () => {
    expect(quickResults(items, "zzz")).toEqual([]);
  });
});
