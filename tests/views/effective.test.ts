import { describe, expect, it } from "vitest";
import { effective } from "../../src/lib/views/effective";
import type { Item } from "../../src/lib/scan/model";

let n = 0;
const item = (o: Partial<Item> & Pick<Item, "kind" | "name">): Item => ({ id: `i${n++}`, layer: "global", file: "/f", value: null, readonly: false, ...o });
const row = (rows: ReturnType<typeof effective>, key: string) => rows.find((r) => r.key === key)!;

describe("effective", () => {
  it("project-local wins over global and flags conflict + duplicate", () => {
    const g = item({ kind: "setting", name: "model", value: "a" });
    const l = item({ kind: "setting", name: "model", value: "b", layer: "project-local", project: "/p" });
    const r = row(effective([g, l], "/p"), "setting:model");
    expect(r.winner).toBe("project-local");
    expect(r.cells).toEqual({ global: { itemId: g.id, value: "a" }, "project-local": { itemId: l.id, value: "b" } });
    expect(r.flags).toEqual(["duplicate", "conflict"]);
  });
  it("same mcp in desktop and global is duplicate, not conflict when equal; Code beats desktop", () => {
    const v = { command: "x", args: [1] };
    const r = row(effective([
      item({ kind: "mcp", name: "fs", layer: "desktop", value: v }),
      item({ kind: "mcp", name: "fs", value: { args: [1], command: "x" } }),
    ], "/p"), "mcp:fs");
    expect(r.flags).toEqual(["duplicate"]);
    expect(r.winner).toBe("global");
  });
  it("desktop-only key: desktop wins, no flags", () => {
    const r = row(effective([item({ kind: "mcp", name: "d", layer: "desktop" })], "/p"), "mcp:d");
    expect(r.winner).toBe("desktop");
    expect(r.flags).toEqual([]);
  });
  it("ignores other projects, plugin and non-matrix kinds; shared beats global", () => {
    const rows = effective([
      item({ kind: "setting", name: "a", layer: "project-local", project: "/other" }),
      item({ kind: "skill", name: "s" }),
      item({ kind: "mcp", name: "p", layer: "plugin", fromPlugin: "x@y" }),
      item({ kind: "hook", name: "Stop", value: 1 }),
      item({ kind: "hook", name: "Stop", value: 2, layer: "project-shared", project: "/p" }),
    ], "/p");
    expect(rows.map((r) => r.key)).toEqual(["hook:Stop"]);
    expect(rows[0].winner).toBe("project-shared");
  });
  it("managed forces undefined winner", () => {
    const r = row(effective([
      item({ kind: "setting", name: "m", value: 1 }),
      item({ kind: "setting", name: "m", value: 2, layer: "managed" }),
    ], "/p"), "setting:m");
    expect(r.winner).toBeUndefined();
    expect(r.flags).toEqual([]);
  });
});
