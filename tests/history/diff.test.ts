import { describe, expect, it } from "vitest";
import { lineDiff } from "../../src/lib/history/diff";
import { sha256 } from "../../src/lib/history/hash";

describe("lineDiff", () => {
  it("diffs a changed middle line", () => {
    expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual([
      { op: "=", line: "a" },
      { op: "-", line: "b" },
      { op: "+", line: "x" },
      { op: "=", line: "c" },
    ]);
  });
  it("handles empty to text", () => {
    expect(lineDiff("", "a\nb")).toEqual([
      { op: "+", line: "a" },
      { op: "+", line: "b" },
    ]);
  });
  it("handles text to empty", () => {
    expect(lineDiff("a\nb", "")).toEqual([
      { op: "-", line: "a" },
      { op: "-", line: "b" },
    ]);
  });
  it("returns nothing for two empties", () => {
    expect(lineDiff("", "")).toEqual([]);
  });
});

describe("sha256", () => {
  it("returns hex digest", async () => {
    expect(await sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
