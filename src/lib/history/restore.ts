import { isSecretPath } from "../claude/redact";
import { getAt, parseJson } from "../json/keypath";
import { writeJsonKey, writeText, type Ctx, type Unrecorded, type WriteResult } from "../write";
import { sha256 } from "./hash";
import { stateKey, type FileChange } from "./store";

export type RestoreChange = { path: string; keyPath?: string[]; current: string | null; target: string | null; touchesSecret: boolean };
export type RestorePlan = { changes: RestoreChange[] };
type Scope = { path?: string; keyPath?: string[] } | "all";
type Unit = { path: string; keyPath?: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function diffPaths(a: unknown, b: unknown, at: string[], out: string[][]) {
  if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[k], b[k], [...at, k], out);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) diffPaths(a[i], b[i], [...at, String(i)], out);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(at);
}

function touchesSecret(u: Unit, current: string | null, target: string | null): boolean {
  if (u.keyPath && isSecretPath(u.keyPath)) return true;
  const parse = (t: string | null) => {
    if (t === null) return undefined;
    const r = parseJson(t);
    return r.ok ? r.value : undefined;
  };
  const out: string[][] = [];
  diffPaths(parse(current), parse(target), u.keyPath ?? [], out);
  return out.some((p) => isSecretPath(p));
}

async function currentContent(ctx: Ctx, u: Unit): Promise<string | null> {
  const text = await ctx.host.read(u.path);
  if (!u.keyPath || text === null) return text;
  const p = parseJson(text);
  const v = p.ok ? getAt(p.value, u.keyPath) : undefined;
  return v === undefined ? null : JSON.stringify(v, null, 2);
}

const hashOrNull = (t: string | null) => (t === null ? null : sha256(t));

export async function planRestore(ctx: Ctx, entryId: string, scope: Scope): Promise<RestorePlan> {
  const all = (await ctx.store.entries()).reverse();
  const idx = all.findIndex((e) => e.id === entryId);
  if (idx < 0) throw new Error(`Unknown history entry ${entryId}`);

  const targets = new Map<string, Unit & { target: string | null }>();
  for (const e of all.slice(0, idx + 1))
    for (const f of e.files) targets.set(stateKey(f.path, f.keyPath), { path: f.path, ...(f.keyPath ? { keyPath: f.keyPath } : {}), target: f.after });
  // units first seen after the entry did not exist then
  for (const u of ctx.store.knownUnits()) {
    const k = stateKey(u.path, u.keyPath);
    if (!targets.has(k)) targets.set(k, { ...u, target: null });
  }
  for (const e of all.slice(idx + 1))
    for (const f of e.files) {
      const k = stateKey(f.path, f.keyPath);
      if (!targets.has(k)) targets.set(k, { path: f.path, ...(f.keyPath ? { keyPath: f.keyPath } : {}), target: null });
    }

  const inScope = (u: Unit) =>
    scope === "all" ||
    ((scope.path === undefined || scope.path === u.path) && (scope.keyPath === undefined || stateKey(u.path, u.keyPath) === stateKey(u.path, scope.keyPath)));

  const changes: RestoreChange[] = [];
  for (const { target, ...u } of targets.values()) {
    if (!inScope(u)) continue;
    const content = await currentContent(ctx, u);
    const current = await hashOrNull(content);
    if (current === target) continue;
    const targetContent = target === null ? null : await ctx.store.get(target);
    changes.push({ ...u, current, target, touchesSecret: touchesSecret(u, content, targetContent) });
  }
  return { changes };
}

export async function applyRestore(ctx: Ctx, plan: RestorePlan): Promise<WriteResult> {
  const files: FileChange[] = [];
  let failure: Extract<WriteResult, { ok: false }> | null = null;
  const label = (c: RestoreChange) => (c.keyPath ? `${c.path} ${c.keyPath.join(".")}` : c.path);

  for (const c of plan.changes) {
    const r = await applyOne(ctx, c);
    if (r.ok) files.push(r.change);
    else {
      const done = files.length ? ` (${files.length} of ${plan.changes.length} restored before the failure)` : "";
      failure = { ...r, message: `Could not restore ${label(c)}: ${r.message}${done}` };
      break;
    }
  }
  if (files.length) {
    const entry = await ctx.store.append({ source: "restore", files });
    if (!failure) return { ok: true, entry };
  }
  return failure ?? { ok: false, reason: "invalid", message: "Nothing to restore" };
}

async function applyOne(ctx: Ctx, c: RestoreChange): Promise<Unrecorded> {
  const text = c.target === null ? null : await ctx.store.get(c.target);
  const extra = { record: false } as const;
  if (!c.keyPath) {
    if (text !== null) return writeText(ctx, c.path, text, c.current, "restore", extra);
    const now = await hashOrNull(await ctx.host.read(c.path));
    if (now !== c.current) return { ok: false, reason: "conflict", message: "File changed on disk" };
    try {
      await ctx.host.trash(c.path);
    } catch (e) {
      return { ok: false, reason: "io", message: e instanceof Error ? e.message : String(e) };
    }
    return { ok: true, change: { path: c.path, before: c.current, after: null } };
  }
  const raw = await ctx.host.read(c.path);
  const parsed = raw === null ? undefined : parseJson(raw);
  const base = parsed?.ok ? getAt(parsed.value, c.keyPath) : undefined;
  if ((await hashOrNull(base === undefined ? null : JSON.stringify(base, null, 2))) !== c.current)
    return { ok: false, reason: "conflict", message: "Value changed on disk" };
  const r = await writeJsonKey(ctx, c.path, c.keyPath, text === null ? undefined : JSON.parse(text), base, "restore", extra);
  // history records keyed units as their JSON content (drift format), not the whole file
  return r.ok ? { ok: true, change: { path: c.path, keyPath: c.keyPath, before: c.current, after: c.target } } : r;
}
