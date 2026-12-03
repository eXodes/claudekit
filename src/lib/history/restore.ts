import { isSecretPath } from "../claude/redact";
import { getAt, parseJson } from "../json/keypath";
import { withLock, writeJsonKey, writeText, type Ctx, type Unrecorded, type WriteResult } from "../write";
import { sha256 } from "./hash";
import { unitContent } from "./unit";
import { stateKey, type Entry, type FileChange } from "./store";

export type RestoreChange = { path: string; keyPath?: string[]; current: string | null; target: string | null; touchesSecret: boolean };
export type Skipped = { path: string; keyPath?: string[]; reason: "not tracked then" | "no longer tracked" };
export type RestorePlan = { changes: RestoreChange[]; skipped: Skipped[]; later?: boolean };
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

const sameKey = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i]);
const stillTracked = (ctx: Ctx, u: Unit) =>
  (ctx.tracks?.(u.path) ?? true) && (u.keyPath ? !!ctx.keyedUnits?.(u.path)?.some((k) => sameKey(k, u.keyPath!)) : !ctx.keyedUnits?.(u.path));

const hashOrNull = (t: string | null) => (t === null ? null : sha256(t));

const unitOf = (f: FileChange): Unit => ({ path: f.path, ...(f.keyPath ? { keyPath: f.keyPath } : {}) });

// State of every unit just after all[pos] (pos -1 is before the first entry); units untouched after pos are left alone.
async function planAt(ctx: Ctx, all: Entry[], pos: number, want: (u: Unit) => boolean): Promise<RestorePlan> {
  const targets = new Map<string, Unit & { target: string | null; baseline?: true }>();
  for (const e of all.slice(0, pos + 1)) for (const f of e.files) targets.set(stateKey(f.path, f.keyPath), { ...unitOf(f), target: f.after });
  for (const e of all.slice(pos + 1))
    for (const f of e.files) {
      const k = stateKey(f.path, f.keyPath);
      if (!targets.has(k)) targets.set(k, { ...unitOf(f), target: f.before, ...(f.before === null && e.source === "baseline" ? { baseline: true as const } : {}) });
    }

  const changes: RestoreChange[] = [];
  const skipped: Skipped[] = [];
  for (const { target, baseline, ...u } of targets.values()) {
    if (!want(u) || (!u.keyPath && ctx.keyedUnits?.(u.path))) continue;
    const content = await currentContent(ctx, u);
    // tracking started after that point: the unit existed then, we just were not watching it
    if (baseline) {
      if (content !== null) skipped.push({ ...u, reason: "not tracked then" });
      continue;
    }
    const current = await hashOrNull(content);
    if (current === target) continue;
    if (!stillTracked(ctx, u)) {
      skipped.push({ ...u, reason: "no longer tracked" });
      continue;
    }
    const targetContent = target === null ? null : await ctx.store.get(target);
    changes.push({ ...u, current, target, touchesSecret: touchesSecret(u, content, targetContent) });
  }
  return { changes, skipped };
}

async function locate(ctx: Ctx, entryId: string) {
  const all = (await ctx.store.entries()).reverse();
  const idx = all.findIndex((e) => e.id === entryId);
  if (idx < 0) throw new Error(`Unknown history entry ${entryId}`);
  return { all, idx };
}

export async function planRestore(ctx: Ctx, entryId: string, scope: Scope): Promise<RestorePlan> {
  const { all, idx } = await locate(ctx, entryId);
  return planAt(ctx, all, idx, (u) =>
    scope === "all" ||
    ((scope.path === undefined || scope.path === u.path) && (scope.keyPath === undefined || stateKey(u.path, u.keyPath) === stateKey(u.path, scope.keyPath))),
  );
}

// Reverts one entry's units to their state as of the previous log entry.
export async function planUndo(ctx: Ctx, entryId: string): Promise<RestorePlan> {
  const { all, idx } = await locate(ctx, entryId);
  const after = new Map(all[idx].files.map((f) => [stateKey(f.path, f.keyPath), f.after]));
  const plan = await planAt(ctx, all, idx - 1, (u) => after.has(stateKey(u.path, u.keyPath)));
  return { ...plan, later: plan.changes.some((c) => c.current !== after.get(stateKey(c.path, c.keyPath))) };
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
  if (!stillTracked(ctx, c)) return { ok: false, reason: "invalid", message: "No longer tracked" };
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
