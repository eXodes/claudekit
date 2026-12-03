export type Format = { indent: string; trailingNewline: boolean };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function getAt(obj: unknown, path: string[]): unknown {
  let cur = obj;
  for (const k of path) {
    if (!isObj(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

export function setAt(obj: unknown, path: string[], value: unknown): unknown {
  if (path.length === 0) return value;
  const [k, ...rest] = path;
  if (Array.isArray(obj) && /^\d+$/.test(k)) {
    const i = Number(k);
    const copy = [...obj];
    const next = rest.length ? setAt(obj[i], rest, value) : value;
    if (next === undefined) copy.splice(i, 1);
    else copy[i] = next;
    return copy;
  }
  const base: Record<string, unknown> = isObj(obj) && !Array.isArray(obj) ? { ...obj } : {};
  const next = rest.length ? setAt(base[k], rest, value) : value;
  if (next === undefined) delete base[k];
  else base[k] = next;
  return base;
}

export function detectFormat(text: string): Format {
  const m = /^([ \t]+)\S/m.exec(text);
  return { indent: m ? m[1] : "  ", trailingNewline: text.endsWith("\n") };
}

export function stringify(obj: unknown, fmt: Format): string {
  return JSON.stringify(obj, null, fmt.indent) + (fmt.trailingNewline ? "\n" : "");
}

export function parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
