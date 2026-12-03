import { describe, expect, it } from "vitest";
import { effective } from "../../src/lib/views/effective";
import { layerFile, overriddenBy, setFrontmatterKey, targets } from "../../src/lib/views/prefs";
import { parseFrontmatter } from "../../src/lib/scan/frontmatter";
import type { Item } from "../../src/lib/scan/model";

const H = "/Users/exo";
const P = `${H}/work/app`;

describe("layerFile", () => {
  it("maps each layer to its settings file", () => {
    expect(layerFile(H, { layer: "global" })).toBe(`${H}/.claude/settings.json`);
    expect(layerFile(H, { layer: "project-shared", project: P })).toBe(`${P}/.claude/settings.json`);
    expect(layerFile(H, { layer: "project-local", project: P })).toBe(`${P}/.claude/settings.local.json`);
  });
  it("lists global first, then shared and local per project", () => {
    const t = targets([P]);
    expect(t.map((x) => x.label)).toEqual(["Global", "app (shared)", "app (local)"]);
    expect(new Set(t.map((x) => x.id)).size).toBe(3);
  });
});

const it_ = (o: Partial<Item> & Pick<Item, "layer" | "name" | "value">): Item => ({
  id: `${o.layer}:${o.project ?? ""}:${o.name}`, kind: "setting", file: "f", readonly: false, keyPath: [o.name], ...o,
});

describe("overriddenBy", () => {
  const items = [
    it_({ layer: "global", name: "model", value: "sonnet" }),
    it_({ layer: "project-local", project: P, name: "model", value: "opus" }),
    it_({ layer: "project-shared", project: P, name: "permissions", value: { defaultMode: "plan" } }),
    it_({ layer: "managed", name: "effortLevel", value: "low" }),
  ];
  it("names higher layers that set the key", () => {
    expect(overriddenBy(items, { layer: "global" }, ["model"], [P])).toEqual(["app (local)"]);
    expect(overriddenBy(items, { layer: "project-shared", project: P }, ["model"], [P])).toEqual(["app (local)"]);
    expect(overriddenBy(items, { layer: "project-local", project: P }, ["model"], [P])).toEqual([]);
  });
  it("checks nested keys and managed policy", () => {
    expect(overriddenBy(items, { layer: "global" }, ["permissions", "defaultMode"], [P])).toEqual(["app (shared)"]);
    expect(overriddenBy(items, { layer: "global" }, ["permissions", "allow"], [P])).toEqual([]);
    expect(overriddenBy(items, { layer: "global" }, ["effortLevel"], [P])).toEqual(["managed policy"]);
  });
  it("uses precomputed effective rows when given", () => {
    const rows = new Map([[P, effective(items, P)]]);
    expect(overriddenBy(items, { layer: "global" }, ["model"], [P], rows)).toEqual(["app (local)"]);
    expect(overriddenBy(items, { layer: "global" }, ["model"], [P], new Map([[P, []]]))).toEqual([]);
  });
});

describe("setFrontmatterKey", () => {
  const T = "---\nname: a\nmodel: sonnet\ndescription: d\n---\nbody\n";
  it("replaces, inserts and removes a key", () => {
    expect(setFrontmatterKey(T, "model", "opus")).toBe(T.replace("sonnet", "opus"));
    const ins = setFrontmatterKey("---\nname: a\n---\nbody\n", "model", "haiku");
    expect(ins).toBe("---\nname: a\nmodel: haiku\n---\nbody\n");
    expect(setFrontmatterKey(T, "model", undefined)).toBe("---\nname: a\ndescription: d\n---\nbody\n");
    expect(setFrontmatterKey("body\n", "model", "opus")).toBe("---\nmodel: opus\n---\nbody\n");
  });
  it("quotes values that need it and round-trips", () => {
    const out = setFrontmatterKey(T, "model", "my model: x");
    const fm = parseFrontmatter(out);
    expect(fm.ok && fm.data.model).toBe("my model: x");
    expect(setFrontmatterKey(T, "model", "sonnet[1m]")).toContain("model: sonnet[1m]\n");
  });
});
