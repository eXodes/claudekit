import { describe, expect, it } from "vitest";
import { parseFrontmatter } from "../../src/lib/scan/frontmatter";

describe("parseFrontmatter", () => {
  it("parses scalars, quotes, inline and block lists", () => {
    const r = parseFrontmatter("---\na: 1\nb: 'x y'\nc: [p, \"q\"]\nd: true\ne:\n  - one\n  - two\nf: >\n  folded\n  text\n---\nbody");
    expect(r).toEqual({ ok: true, data: { a: 1, b: "x y", c: ["p", "q"], d: true, e: ["one", "two"], f: "folded text" }, body: "body" });
  });
  it("treats no frontmatter as empty", () => {
    expect(parseFrontmatter("hello")).toEqual({ ok: true, data: {}, body: "hello" });
  });
  it("reports unterminated quotes, blocks and junk", () => {
    expect(parseFrontmatter("---\na: \"x\n---\n").ok).toBe(false);
    expect(parseFrontmatter("---\na: 1\n").ok).toBe(false);
    expect(parseFrontmatter("---\njunk\n---\n").ok).toBe(false);
  });
});
