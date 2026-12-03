import { describe, expect, it } from "vitest";
import { graph } from "../../src/lib/views/graph";
import { layout } from "../../src/lib/views/layout";
import type { Item } from "../../src/lib/scan/model";

let n = 0;
const item = (o: Partial<Item> & Pick<Item, "kind" | "name">): Item => ({ id: `i${n++}`, layer: "global", file: "/f", value: null, readonly: false, ...o });
const items = [
  item({ kind: "setting", name: "model", value: "a" }),
  item({ kind: "setting", name: "model", layer: "project-local", project: "/p" }),
  item({ kind: "mcp", name: "fs", layer: "desktop" }),
  item({ kind: "mcp", name: "fs" }),
  item({ kind: "mcp", name: "only", layer: "project-shared", project: "/p" }),
  item({ kind: "setting", name: "x", layer: "project-shared", project: "/q" }),
  item({ kind: "hook", name: "Stop", layer: "plugin", fromPlugin: "pl@m" }),
];

describe("graph", () => {
  it("project filter excludes other projects", () => {
    const g = graph(items, { project: "/p" });
    expect(g.nodes.map((x) => x.id)).not.toContain("project:/q");
    expect(g.nodes.map((x) => x.id)).toContain("project:/p");
    expect(graph(items, {}).nodes.map((x) => x.id)).toContain("project:/q");
  });
  it("builds nodes and edges", () => {
    const g = graph(items, { project: "/p" });
    expect(g.nodes.map((x) => x.id).sort()).toEqual(["layer:desktop", "layer:global", "mcp:fs", "mcp:only", "plugin:pl@m", "project:/p"]);
    const e = g.edges.map((x) => `${x.from}>${x.to}:${x.kind}`);
    expect(e).toContain("plugin:pl@m>layer:global:provides");
    expect(e).toContain("project:/p>mcp:only:provides");
    expect(e).toContain("layer:desktop>mcp:fs:provides");
    expect(e).toContain("project:/p>layer:global:overrides");
    expect(e).toContain("layer:desktop>layer:global:duplicates");
  });
});

describe("layout", () => {
  it("is deterministic and layered", () => {
    const g = graph(items, {});
    const a = layout(g, 800);
    expect(layout(graph(items, {}), 800)).toEqual(a);
    expect(a["layer:desktop"].y).toBe(60);
    expect(a["project:/p"].y).toBe(180);
    expect(a["plugin:pl@m"].y).toBe(300);
    expect(a["mcp:fs"].y).toBe(420);
    expect(a["layer:desktop"].x).toBe(200);
    expect(a["layer:global"].x).toBe(600);
  });
});
