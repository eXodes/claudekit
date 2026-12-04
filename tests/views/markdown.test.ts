import { describe, expect, it } from "vitest";
import { inline, markdown } from "../../src/lib/views/markdown";

describe("markdown", () => {
  it("parses inline code, bold, italic and links", () => {
    expect(inline("Set `model` to **opus *now*** via [docs](https://x.dev/a).")).toEqual([
      { t: "text", v: "Set " },
      { t: "code", v: "model" },
      { t: "text", v: " to " },
      { t: "strong", c: [{ t: "text", v: "opus " }, { t: "em", c: [{ t: "text", v: "now" }] }] },
      { t: "text", v: " via " },
      { t: "link", href: "https://x.dev/a", c: [{ t: "text", v: "docs" }] },
      { t: "text", v: "." },
    ]);
  });

  it("leaves non-http links and stray markers as text", () => {
    expect(inline("[x](javascript:alert(1)) a * b")).toEqual([{ t: "text", v: "[x](javascript:alert(1)) a * b" }]);
  });

  it("keeps globs and products as text, not italics", () => {
    for (const s of ["Allow Read(*.env) and Read(*.json)", "Bash(git *) and Bash(npm *)", "2*3*4"]) {
      expect(inline(s)).toEqual([{ t: "text", v: s }]);
    }
    expect(inline("an *important* note")[1]).toEqual({ t: "em", c: [{ t: "text", v: "important" }] });
  });

  it("keeps list numbering across a code block", () => {
    const blocks = markdown("1. Open settings:\n```json\n{}\n```\n2. Save it");
    expect(blocks.map((b) => b.t)).toEqual(["ol", "pre", "ol"]);
    expect(blocks[2]).toMatchObject({ t: "ol", start: 2 });
  });

  it("splits paragraphs, headings and lists, with a list right after a bold line", () => {
    const md = "Intro line\nsecond line\n\n## Title\n**Plugin servers**\n- one\n- `two`\n\n1. first\n2) second";
    expect(markdown(md).map((b) => b.t)).toEqual(["p", "h", "p", "ul", "ol"]);
    const [p, h, , ul, ol] = markdown(md);
    expect(p).toEqual({ t: "p", c: [{ t: "text", v: "Intro line\nsecond line" }] });
    expect(h).toEqual({ t: "h", level: 2, c: [{ t: "text", v: "Title" }] });
    expect(ul).toEqual({ t: "ul", items: [[{ t: "text", v: "one" }], [{ t: "code", v: "two" }]] });
    expect(ol.t === "ol" && ol.items.length).toBe(2);
  });

  it("keeps fenced code verbatim, including an unclosed fence while streaming", () => {
    expect(markdown("```json\n{ \"a\": \"**b**\" }\n```\nafter")).toEqual([
      { t: "pre", v: '{ "a": "**b**" }' },
      { t: "p", c: [{ t: "text", v: "after" }] },
    ]);
    expect(markdown("```\nline one\nline")).toEqual([{ t: "pre", v: "line one\nline" }]);
  });

  it("returns nothing for empty text", () => {
    expect(markdown("  \n\n")).toEqual([]);
  });
});
