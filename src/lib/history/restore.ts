import { isSecretPath } from "../claude/redact";
import { getAt, parseJson } from "../json/keypath";
import { withLock, writeJsonKey, writeText, type Ctx, type Unrecorded, type WriteResult } from "../write";
import { sha256 } from "./hash";
import { unitContent } from "./unit";
import { stateKey, type FileChange, type Source } from "./store";

export type RestoreChange = { path: string; keyPath?: string[]; current: string | null; target: string | null; touchesSecret: boolean };
export type Skipped = { path: string; keyPath?: string[]; reason: "not tracked then" };
export type RestorePlan = { changes: RestoreChange[]; skipped: Skipped[] };
export type Scope = { path?: string; keyPath?: string[] } | "all";
type Unit = { path: string; keyPath?: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const isCont = (v: unknown) => typeof v === "object" && v !== null;

function diffPaths(a: unknown, b: unknown, at: string[], out: string[][]) {
  if (isCont(a) || isCont(b)) {
    const sameKind = isCont(a) && isCont(b) && Array.isArray(a) === Array.isArray(b);
    if (!sameKind) out.push(at);
    const keys = (v: unknown) => (isCont(v) ? Object.keys(v as object) : []);
    const get = (v: unknown, k: string) => (isCont(v) ? (v as Record<string, unknown>)[k] : undefined);
    for (const k of new Set([...keys(a), ...keys(b)])) diffPaths(get(a, k), get(b, k), [...at, k], out);
  } else if (a !== b) out.push(at);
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

export async function currentContent(ctx: Ctx, u: Unit): Promise<string | null> {
  const text = await ctx.host.read(u.path);
  if (!u.keyPath || text === null) return text;
  const p = parseJson(text);
  return p.ok ? unitContent(p.value, u.keyPath) : null;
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

  const upTo = new Set<string>();
  for (const e of all.slice(0, idx + 1)) for (const f of e.files) upTo.add(stateKey(f.path, f.keyPath));
  const firstSource = new Map<string, Source>();
  for (const e of all) for (const f of e.files) if (!firstSource.has(stateKey(f.path, f.keyPath))) firstSource.set(stateKey(f.path, f.keyPath), e.source);

  const changes: RestoreChange[] = [];
  const skipped: Skipped[] = [];
  for (const { target, ...u } of targets.values()) {
    if (!inScope(u) || (!u.keyPath && ctx.keyedUnits?.(u.path))) continue;
    const content = await currentContent(ctx, u);
    const k = stateKey(u.path, u.keyPath);
    // tracking started after that point: the unit existed then, we just were not watching it
    if (target === null && !upTo.has(k) && firstSource.get(k) === "baseline") {
      if (content !== null) skipped.push({ ...u, reason: "not tracked then" });
      continue;
    }
    const current = await hashOrNull(content);
    if (current === target) continue;
    const targetContent = target === null ? null : await ctx.store.get(target);
    changes.push({ ...u, current, target, touchesSecret: touchesSecret(u, content, targetContent) });
  }
  return { changes, skipped };
}

// Reverts one entry's files and units to their state as of the previous log entry.
export async function planUndo(ctx: Ctx, entryId: string): Promise<RestorePlan> {
  const all = (await ctx.store.entries()).reverse();
  const idx = all.findIndex((e) => e.id === entryId);
  if (idx < 0) throw new Error(`Unknown history entry ${entryId}`);
  const entry = all[idx];
  const changes = new Map<string, RestoreChange>();
  const skipped = new Map<string, Skipped>();
  for (const f of entry.files) {
    const u: Unit = { path: f.path, ...(f.keyPath ? { keyPath: f.keyPath } : {}) };
    const key = stateKey(u.path, u.keyPath);
    if (changes.has(key)) continue;
    if (idx > 0) {
      const p = await planRestore(ctx, all[idx - 1].id, u);
      for (const c of p.changes) changes.set(stateKey(c.path, c.keyPath), c);
      for (const x of p.skipped) skipped.set(stateKey(x.path, x.keyPath), x);
      continue;
    }
    if (f.before === null && entry.source === "baseline") {
      if ((await currentContent(ctx, u)) !== null) skipped.set(key, { ...u, reason: "not tracked then" });
      continue;
    }
    const content = await currentContent(ctx, u);
    const current = await hashOrNull(content);
    if (current === f.before) continue;
    const targetContent = f.before === null ? null : await ctx.store.get(f.before);
    changes.set(key, { ...u, current, target: f.before, touchesSecret: touchesSecret(u, content, targetContent) });
  }
  return { changes: [...changes.values()], skipped: [...skipped.values()] };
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
    return withLock(ctx, c.path, async (): Promise<Unrecorded> => {
      const now = await hashOrNull(await ctx.host.read(c.path));
      if (now !== c.current) return { ok: false, reason: "conflict", message: "File changed on disk" };
      try {
        await ctx.host.trash(c.path);
      } catch (e) {
        return { ok: false, reason: "io", message: e instanceof Error ? e.message : String(e) };
      }
      return { ok: true, change: { path: c.path, before: c.current, after: null } };
    }).catch((e): Unrecorded => ({ ok: false, reason: "io", message: e instanceof Error ? e.message : String(e) }));
  }
  const raw = await ctx.host.read(c.path);
  const parsed = raw === null ? undefined : parseJson(raw);
  const base = parsed?.ok ? getAt(parsed.value, c.keyPath) : undefined;
  if ((await hashOrNull(parsed?.ok ? unitContent(parsed.value, c.keyPath) : null)) !== c.current)
    return { ok: false, reason: "conflict", message: "Value changed on disk" };
  const r = await writeJsonKey(ctx, c.path, c.keyPath, text === null ? undefined : JSON.parse(text), base, "restore", extra);
  // history records keyed units as their JSON content (drift format), not the whole file
  return r.ok ? { ok: true, change: { path: c.path, keyPath: c.keyPath, before: c.current, after: c.target } } : r;
}
