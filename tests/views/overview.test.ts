import { describe, expect, it } from "vitest";
import type { Finding } from "../../src/lib/checks/types";
import type { Item } from "../../src/lib/scan/model";
import { overview } from "../../src/lib/views/overview";

const item = (id: string, name: string, file: string) => ({ id, name, file }) as Item;
const f = (check: string, severity: Finding["severity"], itemId: string, message = "m"): Finding => ({ check, severity, itemId, message });

describe("overview", () => {
  it("counts each severity", () => {
    const r = overview([f("a", "error", "1"), f("b", "error", "1"), f("c", "warning", "1"), f("d", "info", "1")], [item("1", "x", "/x")]);
    expect({ errors: r.errors, warnings: r.warnings, infos: r.infos }).toEqual({ errors: 2, warnings: 1, infos: 1 });
  });

  it("groups by check, errors first", () => {
    const items = [item("1", "x", "/x")];
    expect(overview([f("a-check", "warning", "1"), f("b-check", "error", "1")], items).groups.map((g) => g.check)).toEqual(["b-check", "a-check"]);
    expect(overview([f("z", "warning", "1"), f("a", "warning", "1")], items).groups.map((g) => g.check)).toEqual(["a", "z"]);
  });

  it("group severity is the worst row", () => {
    const r = overview([f("c", "warning", "1"), f("c", "error", "2")], [item("1", "a", "/a"), item("2", "b", "/b")]);
    expect(r.groups[0].severity).toBe("error");
    expect(r.groups[0].rows[0].severity).toBe("error");
  });

  it("labels findings for removed items", () => {
    const r = overview([f("c", "warning", "gone")], []);
    expect(r.groups[0].rows[0]).toMatchObject({ name: "(removed item)", file: "", exists: false });
  });

  it("info-only is all clear", () => {
    const r = overview([f("c", "info", "1")], [item("1", "x", "/x")]);
    expect(r.errors === 0 && r.warnings === 0).toBe(true);
    expect(r.groups[0].severity).toBe("info");
  });

  it("empty", () => {
    expect(overview([], [])).toEqual({ errors: 0, warnings: 0, infos: 0, groups: [] });
  });
});
