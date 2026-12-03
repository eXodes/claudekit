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

it("diffs a large file with one changed line without building a full table", () => {
  const lines = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
  const changed = [...lines];
  changed[2500] = "changed";
  const d = lineDiff(lines.join("\n"), changed.join("\n"));
  expect(d.filter((l) => l.op === "-")).toEqual([{ op: "-", line: "line 2500" }]);
  expect(d.filter((l) => l.op === "+")).toEqual([{ op: "+", line: "changed" }]);
  expect(d).toHaveLength(5001);
});

it("falls back to remove-then-add when the changed middle is too large", () => {
  const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join("\n");
  const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join("\n");
  const d = lineDiff(a, b);
  expect(d.slice(0, 3000).every((l) => l.op === "-")).toBe(true);
  expect(d.slice(3000).every((l) => l.op === "+")).toBe(true);
});
