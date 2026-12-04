// Parsed into a tree so the view renders real elements: Claude output must never go through {@html}.
export type Inline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "strong" | "em"; c: Inline[] }
  | { t: "link"; href: string; c: Inline[] };

export type Block =
  | { t: "p"; c: Inline[] }
  | { t: "h"; level: number; c: Inline[] }
  | { t: "ul"; items: Inline[][] }
  | { t: "ol"; start: number; items: Inline[][] }
  | { t: "pre"; v: string };

// Bold may hold one level of italic, as in **opus *now***. Links are http(s) only.
// Italic needs a word start after its opening * and no word char before it, so globs like *.json, Bash(npm *) and 2*3*4 stay text.
const INLINE = /`([^`]+)`|\*\*((?:[^*]|\*(?!\*)[^*]*\*)+?)\*\*|(?<![\p{L}\p{N}_*])\*([\p{L}\p{N}_`[](?:[^*]*?[^*\s])?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gu;

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  const text = (v: string) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last?.t === "text") last.v += v;
    else out.push({ t: "text", v });
  };
  let at = 0;
  for (const m of s.matchAll(INLINE)) {
    text(s.slice(at, m.index));
    if (m[1] !== undefined) out.push({ t: "code", v: m[1] });
    else if (m[2] !== undefined) out.push({ t: "strong", c: inline(m[2]) });
    else if (m[3] !== undefined) out.push({ t: "em", c: inline(m[3]) });
    else out.push({ t: "link", href: m[5], c: inline(m[4]) });
    at = m.index + m[0].length;
  }
  text(s.slice(at));
  return out;
}

const FENCE = /^\s*```/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const UL = /^\s*[-*+]\s+(.*)$/;
const OL = /^\s*(\d+)[.)]\s+(.*)$/;

// lazy: covers what chat answers use (paragraphs, headings, flat lists, fences); add nesting and tables if answers need them
export function markdown(src: string): Block[] {
  const out: Block[] = [];
  const lines = src.split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ t: "p", c: inline(para.join("\n")) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !FENCE.test(lines[i])) code.push(lines[i]);
      out.push({ t: "pre", v: code.join("\n") });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = HEADING.exec(line);
    const ul = UL.exec(line);
    const ol = ul ? null : OL.exec(line);
    const last = out[out.length - 1];
    if (h) {
      flush();
      out.push({ t: "h", level: h[1].length, c: inline(h[2]) });
    } else if (ul) {
      flush();
      if (last?.t === "ul") last.items.push(inline(ul[1]));
      else out.push({ t: "ul", items: [inline(ul[1])] });
    } else if (ol) {
      flush();
      if (last?.t === "ol") last.items.push(inline(ol[2]));
      // keep the source number so steps split by a code block don't restart at 1
      else out.push({ t: "ol", start: Number(ol[1]), items: [inline(ol[2])] });
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return out;
}
