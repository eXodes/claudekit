import { expandHome, type Host } from "./platform/host";
import { sha256 } from "./history/hash";
import { unitContent } from "./history/unit";
import type { Entry, FileChange, HistoryStore, Source } from "./history/store";
import { detectFormat, getAt, parseJson, setAt, stringify, type Format } from "./json/keypath";

export type Ctx = {
  host: Host;
  store: HistoryStore;
  validate?: (path: string, text: string) => string | null;
  keyedUnits?: (path: string) => string[][] | undefined;
  tracks?: (path: string) => boolean;
};
export type WriteResult =
  | { ok: true; entry: Entry }
  | {
      ok: false;
      reason: "conflict" | "invalid" | "io";
      message: string;
      current?: string;
    };
type Extra = { prompt?: string; record?: false };
export type Unrecorded = Fail | { ok: true; change: FileChange };
type Result<E> = E extends { record: false } ? Unrecorded : WriteResult;
type Fail = Extract<WriteResult, { ok: false }>;

const fail = (reason: Fail["reason"], message: string, current?: string): Fail => ({
  ok: false,
  reason,
  message,
  current,
});
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const stable = (v: unknown): string =>
  v === undefined
    ? "undefined"
    : JSON.stringify(v, (_k, x) =>
        x && typeof x === "object" && !Array.isArray(x)
          ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
          : x,
      );

const validate = (ctx: Ctx, path: string, text: string): string | null => {
  if (path.endsWith(".json")) {
    const p = parseJson(text);
    if (!p.ok) return `Invalid JSON: ${p.error}`;
  }
  return ctx.validate?.(path, text) ?? null;
};

async function realPath(host: Host, path: string): Promise<string> {
  try {
    return await host.realpath(path);
  } catch (e) {
    if ((await host.stat(path))?.isLink) throw new Error(`Dangling symlink: ${msg(e)}`);
    return expandHome(host.home, path);
  }
}

const locks = new Map<string, Promise<unknown>>();
async function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(key) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  try {
    return await run;
  } finally {
    if (locks.get(key) === tail) locks.delete(key);
  }
}

type Plan = { next: string } | Fail;

export async function withLock<T>(ctx: Ctx, path: string, fn: () => Promise<T>): Promise<T> {
  return serialized(await realPath(ctx.host, path), fn);
}

async function commit(
  ctx: Ctx,
  path: string,
  keyPath: string[] | undefined,
  source: Source,
  extra: Extra | undefined,
  plan: (current: string | null) => Plan | Promise<Plan>,
): Promise<WriteResult> {
  const { host, store } = ctx;
  let tmp: string | null = null;
  try {
    const real = await realPath(host, path);
    return await serialized(real, () => run(real));
  } catch (e) {
    return fail("io", msg(e));
  }

  async function run(real: string): Promise<WriteResult> {
    try {
      let unit: string[] | undefined;
      const units = ctx.keyedUnits?.(path);
      if (units && !keyPath) return fail("invalid", `${path} is tracked by key; write individual keys`);
      if (units && keyPath) {
        unit = units.find((u) => u.length <= keyPath.length && u.every((k, i) => k === keyPath[i]));
        if (!unit) return fail("invalid", `${keyPath.join(".")} is not a tracked unit of ${path}`);
      }
      const current = await host.read(real);
      const p = await plan(current);
      if ("ok" in p) return p;
      const err = validate(ctx, path, p.next);
      if (err !== null) return fail("invalid", err);
      const content = async (text: string | null) => {
        if (text === null) return null;
        if (!unit) return text;
        const parsed = parseJson(text);
        return parsed.ok ? unitContent(parsed.value, unit) : null;
      };
      const [b, a] = [await content(current), await content(p.next)];
      const before = b === null ? null : await store.put(b);
      const after = a === null ? null : await store.put(a);
      tmp = `${real}.claudekit-tmp`;
      // copying first keeps the original file mode (a 0600 file must not come back 0644)
      if (current !== null) await host.copy(real, tmp);
      await host.write(tmp, p.next);
      await host.rename(tmp, real);
      tmp = null;
      const change: FileChange = { path, ...(unit ? { keyPath: unit } : {}), before, after };
      if (extra?.record === false) return { ok: true, change } as unknown as WriteResult;
      const entry = await store.append({
        source,
        files: [change],
        ...(extra?.prompt !== undefined ? { prompt: extra.prompt } : {}),
      });
      return { ok: true, entry };
    } catch (e) {
      if (tmp) await host.remove(tmp).catch(() => {});
      return fail("io", msg(e));
    }
  }
}

export function writeText<E extends Extra | undefined = undefined>(
  ctx: Ctx,
  path: string,
  next: string,
  baseHash: string | null,
  source: Source,
  extra?: E,
): Promise<Result<E>> {
  return commit(ctx, path, undefined, source, extra, async (current) => {
    const hash = current === null ? null : await sha256(current);
    return hash === baseHash ? { next } : fail("conflict", "File changed on disk", current ?? undefined);
  }) as Promise<Result<E>>;
}

export function writeJsonKey<E extends Extra | undefined = undefined>(
  ctx: Ctx,
  path: string,
  keyPath: string[],
  next: unknown,
  baseValue: unknown,
  source: Source,
  extra?: E,
): Promise<Result<E>> {
  return commit(ctx, path, keyPath, source, extra, (current) => {
    let root: unknown = {};
    let fmt: Format = { indent: "  ", trailingNewline: true };
    if (current !== null) {
      const p = parseJson(current);
      if (!p.ok) return fail("invalid", `Invalid JSON: ${p.error}`, current);
      root = p.value;
      fmt = detectFormat(current);
    }
    let cur = root;
    for (const k of keyPath.slice(0, -1)) {
      if (cur === undefined) break;
      if (cur === null || typeof cur !== "object" || Array.isArray(cur))
        return fail("conflict", "Parent value changed on disk", current ?? undefined);
      cur = (cur as Record<string, unknown>)[k];
    }
    if (cur !== undefined && (cur === null || typeof cur !== "object" || Array.isArray(cur)) && keyPath.length)
      return fail("conflict", "Parent value changed on disk", current ?? undefined);
    if (stable(getAt(root, keyPath)) !== stable(baseValue))
      return fail("conflict", "Value changed on disk", current ?? undefined);
    return { next: stringify(setAt(root, keyPath, next), fmt) };
  }) as Promise<Result<E>>;
}
