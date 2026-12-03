import { canEdit } from "../editable";
import type { Finding } from "../checks/types";
import { getAt, parseJson } from "../json/keypath";
import type { Prefs } from "../prefs";
import { parseFrontmatter } from "../scan/frontmatter";
import type { Item } from "../scan/model";
import { mergeProposal, PH, redactValue } from "./redact";

export type Proposal = {
  itemId: string;
  file: string;
  keyPath?: string[];
  before: string;
  after: string;
  reason: string;
  value?: unknown;
  base?: unknown;
  keepsSecrets?: boolean;
};
export type SampleTool = { name: string; description: string; inputSchema?: object; execute(input: any): Promise<unknown> };
export type ToolState = { items: Item[]; findings: Finding[]; read?: (path: string) => Promise<string | null> };
type Merged = { ok: true; value: unknown } | { ok: false; message: string };

const MAX_TEXT = 30000;
const MAX_LIST = 200;
const ACTION_KEYS = new Set(["mcpServers", "enabledPlugins"]);

const pretty = (v: unknown) => (v === undefined ? "" : JSON.stringify(v, null, 2));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const red = (v: unknown, keyPath: string[], extra: string[]) => redactValue(v, keyPath, extra);
const redLines = (t: string, extra: string[]) => t.split("\n").map((l) => red(l, [], extra) as string).join("\n");

export function sampleOptions(c: Prefs["claude"]) {
  return { modelTier: c.modelTier, ...(c.model ? { model: c.model } : {}), ...(c.effort ? { effort: c.effort } : {}) };
}

// Redaction is line-local, so a placeholder line maps back to exactly one real line.
export function mergeText(real: string, proposed: string, extra: string[] = []): Merged {
  const back = new Map<string, string | null>();
  for (const l of real.split("\n")) {
    const k = red(l, [], extra) as string;
    back.set(k, back.has(k) && back.get(k) !== l ? null : l);
  }
  const out: string[] = [];
  const lines = proposed.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const real = back.get(l);
    if (real === null) return { ok: false, message: `Line ${i + 1} matches more than one redacted line` };
    if (real !== undefined) out.push(real);
    else if (l.includes(PH)) return { ok: false, message: `Placeholder cannot be restored on line ${i + 1}` };
    else if (red(l, [], extra) !== l) return { ok: false, message: `Cannot set a secret value on line ${i + 1}` };
    else out.push(l);
  }
  return { ok: true, value: out.join("\n") };
}

const flat = (v: unknown, p = "", out = new Map<string, string | undefined>()) => {
  if (Array.isArray(v)) {
    if (!v.length) out.set(p, "[]");
    v.forEach((x, i) => flat(x, `${p}/${i}`, out));
  } else if (v && typeof v === "object") {
    const e = Object.entries(v);
    if (!e.length) out.set(p, "{}");
    for (const [k, x] of e) flat(x, `${p}/${k}`, out);
  } else out.set(p, JSON.stringify(v));
  return out;
};

export function keepsSecrets(real: unknown, merged: unknown, keyPath: string[] = [], extra: string[] = []): boolean {
  if (typeof real === "string" && typeof merged === "string") {
    const secret = new Set(real.split("\n").filter((l) => red(l, keyPath, extra) !== l));
    const lines = merged.split("\n");
    const others = (t: string) => t.split("\n").filter((l) => !secret.has(l)).join("\n");
    return [...secret].some((l) => lines.includes(l)) && others(real) !== others(merged);
  }
  const r = flat(real);
  const m = flat(merged);
  const redacted = flat(red(real, keyPath, extra));
  const secret = new Set([...r.keys()].filter((k) => redacted.get(k) !== r.get(k)));
  if (![...secret].some((k) => m.has(k) && m.get(k) === r.get(k))) return false;
  return [...new Set([...r.keys(), ...m.keys()])].some((k) => !secret.has(k) && r.get(k) !== m.get(k));
}

const isText = (i: Item) => !i.keyPath;
// Raw text of a JSON file or of anything that failed to parse cannot be redacted by structure, so it never reaches Claude.
const unparsed = (i: Item) => !!i.error || (i.file.endsWith(".json") && !i.keyPath);
const errorKind = (i: Item) => i.error?.split(":")[0];

type TextView = { ok: false } | { ok: true; secret: false; text: string } | { ok: true; secret: true; frontmatter: unknown; body: string };

const fmEnd = (lines: string[]) => (lines[0]?.replace(/^\uFEFF/, "").trimEnd() === "---" ? lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---") : -1);
const isComment = (l: string) => l.trim().startsWith("#");

// A flow list of plain scalars parses cleanly; maps, nested lists and `key: value` items do not.
const plainFlowList = (v: string) => {
  const inner = v.slice(1, -1);
  return v.endsWith("]") && !/[{[\]]/.test(inner) && !inner.split(",").some((x) => /^["']?[\w-]+:\s/.test(x.trim()));
};

// Frontmatter can hold env or headers under names that line redaction misses, and the parser flattens nested
// maps and flow maps into strings. Those keys are hidden whole and the file is shown only structured.
// Frontmatter comments are never sent.
export function textView(text: string, extra: string[] = []): TextView {
  const fm = parseFrontmatter(text);
  if (!fm.ok) return { ok: false };
  const nested = new Set<string>();
  let secretComment = false;
  const lines = text.split("\n");
  const end = fmEnd(lines);
  let key = "";
  for (const l of lines.slice(1, Math.max(end, 1))) {
    const top = /^([A-Za-z_][\w-]*):(.*)$/.exec(l);
    if (isComment(l)) secretComment ||= red(l, [], extra) !== l;
    else if (top) {
      key = top[1];
      const v = top[2].trim();
      if (v.startsWith("{") || (v.startsWith("[") && !plainFlowList(v))) nested.add(key);
    } else if (key && /^\s+(-\s+)?([{[]|[^\s:#][^:]*:(\s|$))/.test(l)) nested.add(key);
  }
  const data = Object.fromEntries(Object.entries(fm.data).map(([k, v]) => [k, nested.has(k) ? PH : v]));
  const redacted = red(data, [], extra);
  if (!nested.size && !secretComment && JSON.stringify(redacted) === JSON.stringify(fm.data))
    return { ok: true, secret: false, text: redLines(lines.filter((l, i) => !(i > 0 && i < end && isComment(l))).join("\n"), extra) };
  return { ok: true, secret: true, frontmatter: redacted, body: redLines(fm.body, extra) };
}

// Claude never sees frontmatter comments, so put each back after the line it followed.
export function restoreComments(real: string, merged: string): string {
  const r = real.split("\n");
  const rEnd = fmEnd(r);
  const out = merged.split("\n");
  if (rEnd < 0 || fmEnd(out) < 0) return merged;
  let anchor = r[0];
  const moves: [string, string][] = [];
  for (const l of r.slice(1, rEnd)) {
    if (isComment(l)) moves.push([anchor, l]);
    else anchor = l;
  }
  for (const [after, c] of moves) {
    const end = fmEnd(out);
    if (out.slice(1, end).includes(c)) continue;
    const at = after === r[0] ? 0 : out.findIndex((l, i) => i > 0 && i < end && l === after);
    out.splice(at >= 0 ? at + 1 : end, 0, c);
  }
  return out.join("\n");
}

const isPrefix = (a: string[], b: string[]) => a.length <= b.length && a.every((k, i) => k === b[i]);

export function makeTools(getState: () => ToolState, onPropose: (p: Proposal) => void, extra: string[]): SampleTool[] {
  const find = (id: unknown) => getState().items.find((i) => i.id === id);

  async function real(file: string, keyPath: string[] | undefined, fallback: unknown): Promise<Merged> {
    const read = getState().read;
    if (!read) return keyPath || typeof fallback === "string" ? { ok: true, value: fallback } : { ok: false, message: "Cannot read this file" };
    const text = await read(file);
    if (!keyPath) return text === null ? { ok: false, message: "File no longer exists" } : { ok: true, value: text };
    if (text === null) return { ok: true, value: undefined };
    const p = parseJson(text);
    return p.ok ? { ok: true, value: getAt(p.value, keyPath) } : { ok: false, message: "File is not valid JSON" };
  }

  const findingText = (f: Finding) => {
    const i = find(f.itemId);
    return i?.error ? (errorKind(i) ?? "error") : red(f.message, [], extra);
  };

  async function textOf(i: Item): Promise<TextView | null> {
    const r = await real(i.file, undefined, i.value);
    return r.ok && typeof r.value === "string" ? textView(r.value, extra) : null;
  }
  // Editable means propose_change would accept it.
  const editable = (i: Item, tv?: TextView | null) => canEdit(i) && !unparsed(i) && (!isText(i) || (!!tv && tv.ok && !tv.secret));
  const shown = (tv: TextView) => (!tv.ok ? null : tv.secret ? { frontmatter: tv.frontmatter, body: tv.body } : { text: tv.text });

  const summary = (i: Item, tv?: TextView | null) => ({
    id: i.id, kind: i.kind, name: i.name, layer: i.layer, ...(i.project ? { project: i.project } : {}), file: i.file,
    ...(i.fromPlugin ? { plugin: i.fromPlugin } : {}), ...(i.disabled ? { disabled: true } : {}), readonly: i.readonly, editable: editable(i, tv),
  });

  // Returns the item to write and the key path, or a refusal.
  function target(input: { item_id?: unknown; file?: unknown; key_path?: unknown }): { item?: Item; file: string; keyPath?: string[] } | string {
    if (typeof input.item_id === "string") {
      const i = find(input.item_id);
      if (!i) return `No item with id ${input.item_id}`;
      if (!canEdit(i)) return `${i.name} cannot be changed here (${i.kind}${i.readonly ? ", read-only" : ""}). Plugins, skills, MCP servers and extensions only support actions.`;
      if (unparsed(i)) return `${i.name} could not be parsed. Fix the JSON in the editor first.`;
      return { item: i, file: i.file, keyPath: i.keyPath };
    }
    const kp = input.key_path;
    if (typeof input.file !== "string" || !Array.isArray(kp) || !kp.length || !kp.every((k) => typeof k === "string"))
      return "Give item_id, or file and a non-empty key_path";
    const inFile = getState().items.filter((i) => i.file === input.file && i.keyPath);
    if (!inFile.some((i) => canEdit(i) && (i.kind === "setting" || i.kind === "hook"))) return `${input.file} is not an editable settings file`;
    if (ACTION_KEYS.has(kp[0])) return `${kp[0]} cannot be changed here. Use the item's actions instead.`;
    const clash = inFile.find((i) => isPrefix(i.keyPath!, kp) || isPrefix(kp, i.keyPath!));
    if (clash && !canEdit(clash)) return `${clash.name} cannot be changed here`;
    const exact = inFile.find((i) => i.keyPath!.join("\0") === kp.join("\0"));
    return { item: exact, file: input.file, keyPath: kp };
  }

  return [
    {
      name: "list_items",
      description: "List config items (settings, hooks, MCP servers, plugins, skills, agents, commands, memory files). Values are previews with secrets redacted.",
      inputSchema: { type: "object", properties: { kind: { type: "string" }, project: { type: "string" }, query: { type: "string" } } },
      async execute(input: { kind?: string; project?: string; query?: string } = {}) {
        const q = input.query?.toLowerCase();
        const all = getState().items.filter(
          (i) => (!input.kind || i.kind === input.kind) && (!input.project || i.project === input.project) && (!q || `${i.name} ${i.file}`.toLowerCase().includes(q)),
        );
        const items = [];
        for (const i of all.slice(0, MAX_LIST)) {
          if (unparsed(i)) {
            items.push({ ...summary(i), ...(i.error ? { error: errorKind(i) } : {}) });
            continue;
          }
          const tv = isText(i) ? await textOf(i) : undefined;
          const v = isText(i) ? (tv ? shown(tv) : null) : red(i.value, i.keyPath ?? [], extra);
          items.push({ ...summary(i, tv), preview: clip(JSON.stringify(v) ?? "", 120) });
        }
        return { total: all.length, items };
      },
    },
    {
      name: "read_item",
      description: "Read one item in full. Secrets are replaced by ‹redacted›; keep the placeholder as is in proposals to keep the real value.",
      inputSchema: { type: "object", properties: { item_id: { type: "string" } }, required: ["item_id"] },
      async execute(input: { item_id: string }) {
        const i = find(input?.item_id);
        if (!i) throw new Error(`No item with id ${input?.item_id}`);
        const findings = getState().findings.filter((f) => f.itemId === i.id).map((f) => ({ severity: f.severity, message: findingText(f) }));
        const extras = { ...(i.keyPath ? { keyPath: i.keyPath } : {}), ...(i.error ? { error: errorKind(i) } : {}), findings };
        if (unparsed(i))
          return { ...summary(i), ...extras, note: i.error ? "This file could not be parsed, so its content is not shown." : "The content of this item is not shown." };
        if (isText(i)) {
          const tv = await textOf(i);
          const base = { ...summary(i, tv), ...extras };
          if (!tv) return base;
          if (!tv.ok) return { ...base, note: "The frontmatter could not be parsed, so its content is not shown." };
          return tv.secret ? { ...base, frontmatter: tv.frontmatter, body: clip(tv.body, MAX_TEXT) } : { ...base, text: clip(tv.text, MAX_TEXT) };
        }
        const base = { ...summary(i), ...extras };
        const r = await real(i.file, i.keyPath, i.value);
        return { ...base, value: red(r.ok ? r.value : i.value, i.keyPath ?? [], extra) };
      },
    },
    {
      name: "list_findings",
      description: "List local check findings (errors, warnings, info) with the item they belong to.",
      inputSchema: { type: "object", properties: { item_id: { type: "string" }, severity: { type: "string", enum: ["error", "warning", "info"] } } },
      async execute(input: { item_id?: string; severity?: string } = {}) {
        const all = getState().findings.filter((f) => (!input.item_id || f.itemId === input.item_id) && (!input.severity || f.severity === input.severity));
        return { total: all.length, findings: all.slice(0, MAX_LIST).map((f) => ({ ...f, message: findingText(f) })) };
      },
    },
    {
      name: "propose_change",
      description:
        "Propose a change for the user to review. Nothing is written until they apply it. Give item_id, or file plus key_path to add a key to a settings file. new_value is the complete new JSON value for keyed items, or the complete new file text for text items. Never put secrets in values; keep ‹redacted› where it was.",
      inputSchema: {
        type: "object",
        properties: { item_id: { type: "string" }, file: { type: "string" }, key_path: { type: "array", items: { type: "string" } }, new_value: {}, reason: { type: "string" } },
        required: ["new_value", "reason"],
      },
      async execute(input: { item_id?: string; file?: string; key_path?: string[]; new_value?: unknown; reason?: string }) {
        const no = (error: string) => ({ ok: false, error });
        const t = target(input ?? {});
        if (typeof t === "string") return no(t);
        if (input.new_value === undefined) return no("new_value is required");
        const text = !t.keyPath;
        if (text && typeof input.new_value !== "string") return no("new_value must be the full file text for this item");
        const r = await real(t.file, t.keyPath, t.item?.value);
        if (!r.ok) return no(r.message);
        if (text) {
          const fm = textView(r.value as string, extra);
          if (!fm.ok) return no("The frontmatter could not be parsed. Edit this file in the editor.");
          if (fm.secret) return no("This file has secrets in its frontmatter. Edit this file in the editor.");
        }
        const merged = text ? mergeText(r.value as string, input.new_value as string, extra) : mergeProposal(r.value, input.new_value, t.keyPath, extra);
        if (!merged.ok) return no(merged.message);
        if (text) merged.value = restoreComments(r.value as string, merged.value as string);
        const before = text ? (r.value as string) : pretty(r.value);
        const after = text ? (merged.value as string) : pretty(merged.value);
        if (before === after) return no("No change from the current value");
        onPropose({
          itemId: t.item?.id ?? `${t.file}#${t.keyPath!.join(".")}`,
          file: t.file,
          ...(t.keyPath ? { keyPath: t.keyPath } : {}),
          before,
          after,
          reason: typeof input.reason === "string" ? input.reason : "",
          value: merged.value,
          base: r.value,
          keepsSecrets: keepsSecrets(r.value, merged.value, t.keyPath ?? [], extra),
        });
        return { ok: true, message: "Shown to the user as a change card. Nothing is written until they apply it." };
      },
    },
  ];
}
