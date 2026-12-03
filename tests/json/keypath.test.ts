import { describe, expect, it } from "vitest";
import { lineDiff } from "../../src/lib/history/diff";
import { detectFormat, getAt, parseJson, setAt, stringify } from "../../src/lib/json/keypath";

describe("getAt", () => {
  it("reads nested values and returns undefined for missing paths", () => {
    const o = { a: { b: [1, { c: 3 }] } };
    expect(getAt(o, ["a", "b", "1", "c"])).toBe(3);
    expect(getAt(o, ["a", "x", "y"])).toBeUndefined();
    expect(getAt(o, [])).toBe(o);
  });
});

describe("setAt", () => {
  it("sets nested values without mutating the input", () => {
    const o = { a: { b: 1 }, k: 1 };
    const r = setAt(o, ["a", "b"], 2);
    expect(r).toEqual({ a: { b: 2 }, k: 1 });
    expect(o).toEqual({ a: { b: 1 }, k: 1 });
  });
  it("creates missing intermediate objects and appends new keys", () => {
    const r = setAt({ z: 1 }, ["a", "b", "c"], true);
    expect(r).toEqual({ z: 1, a: { b: { c: true } } });
    expect(Object.keys(r as object)).toEqual(["z", "a"]);
  });
  it("deletes a key when value is undefined", () => {
    const o = { a: { b: 1, c: 2 } };
    const r = setAt(o, ["a", "b"], undefined);
    expect(r).toEqual({ a: { c: 2 } });
    expect("b" in (r as { a: object }).a).toBe(false);
    expect(o.a.b).toBe(1);
  });
  it("indexes arrays by numeric segments", () => {
    const o = { l: [1, 2, 3] };
    expect(setAt(o, ["l", "1"], 9)).toEqual({ l: [1, 9, 3] });
    expect(o.l).toEqual([1, 2, 3]);
    expect(setAt(o, ["l", "0"], undefined)).toEqual({ l: [2, 3] });
  });
  it("replaces non-object parents", () => {
    expect(setAt({ a: 1 }, ["a", "b"], 2)).toEqual({ a: { b: 2 } });
  });
});

describe("parseJson", () => {
  it("never throws", () => {
    expect(parseJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    const r = parseJson("{nope");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBeTruthy();
  });
});

describe("detectFormat", () => {
  it("detects indent and trailing newline", () => {
    expect(detectFormat('{\n  "a": 1\n}\n')).toEqual({ indent: "  ", trailingNewline: true });
    expect(detectFormat('{\n    "a": 1\n}')).toEqual({ indent: "    ", trailingNewline: false });
    expect(detectFormat('{\n\t"a": 1\n}')).toEqual({ indent: "\t", trailingNewline: false });
    expect(detectFormat('{"a":1}')).toEqual({ indent: "  ", trailingNewline: false });
  });
});

describe("formatting preservation", () => {
  const indents = ["  ", "    ", "\t"];
  for (const ind of indents)
    for (const nl of [true, false])
      it(`only the changed line differs (indent ${JSON.stringify(ind)}, newline ${nl})`, () => {
        const t = JSON.stringify({ x: 1, a: 1, nested: { y: [1, 2] }, z: "q" }, null, ind) + (nl ? "\n" : "");
        const p = parseJson(t);
        if (!p.ok) throw new Error(p.error);
        const out = stringify(setAt(p.value, ["a"], 2), detectFormat(t));
        const d = lineDiff(t, out).filter((l) => l.op !== "=");
        expect(d).toEqual([
          { op: "-", line: `${ind}"a": 1,` },
          { op: "+", line: `${ind}"a": 2,` },
        ]);
      });
});
