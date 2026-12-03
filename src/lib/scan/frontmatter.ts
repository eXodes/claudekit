export type Frontmatter = { ok: true; data: Record<string, unknown>; body: string } | { ok: false; error: string };

const unquote = (s: string) => {
  const q = s[0];
  if ((q === '"' || q === "'") && s.length > 1 && s.endsWith(q)) return s.slice(1, -1);
  if (q === '"' || q === "'") throw new Error(`unterminated quote: ${s}`);
  return s;
};

const scalar = (raw: string): unknown => {
  const s = raw.trim();
  if (s === "true" || s === "false") return s === "true";
  if (/^-?\d+$/.test(s)) return Number(s);
  return unquote(s);
};

const value = (raw: string): unknown => {
  const s = raw.trim();
  if (/^[|>][+-]?$/.test(s)) return "";
  if (s.startsWith("[") && s.endsWith("]")) return s.slice(1, -1).trim() ? s.slice(1, -1).split(",").map(scalar) : [];
  return scalar(s);
};

export function parseFrontmatter(text: string): Frontmatter {
  const t = text.replace(/^﻿/, "");
  if (!/^---\r?\n/.test(t)) return { ok: true, data: {}, body: t };
  const lines = t.split(/\r?\n/);
  const end = lines.indexOf("---", 1);
  if (end < 0) return { ok: false, error: "unterminated frontmatter" };
  const data: Record<string, unknown> = {};
  let key: string | null = null;
  try {
    for (let i = 1; i < end; i++) {
      const line = lines[i];
      const s = line.trim();
      if (!s || s.startsWith("#")) continue;
      const li = /^\s*-\s+(.*)$/.exec(line);
      const kv = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(line);
      if (li && key !== null && !kv) {
        const cur = data[key];
        if (cur === "") data[key] = [scalar(li[1])];
        else if (Array.isArray(cur)) cur.push(scalar(li[1]));
        else throw new Error(`line ${i + 1}: list item under scalar key "${key}"`);
      } else if (/^\s/.test(line) && key !== null) {
        const cur = data[key];
        if (typeof cur !== "string") throw new Error(`line ${i + 1}: unexpected continuation`);
        data[key] = `${cur} ${s}`.trim();
      } else if (kv) {
        key = kv[1];
        data[key] = kv[2] === undefined ? "" : value(kv[2]);
      } else throw new Error(`line ${i + 1}: cannot parse "${s}"`);
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true, data, body: lines.slice(end + 1).join("\n") };
}
