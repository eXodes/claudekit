import type { Host } from "../platform/host";
import { getAt, parseJson } from "../json/keypath";
import type { Tracked } from "../scan/tracked";
import { sha256 } from "./hash";
import type { Entry, FileChange, HistoryStore, Source } from "./store";

type Unit = { path: string; keyPath?: string[]; content: string | null };

export async function snapshotUnit(host: Host, t: Tracked): Promise<Unit[]> {
  const text = await host.read(t.path);
  if (!t.keyPaths) return [{ path: t.path, content: text }];
  let parsed: unknown;
  if (text !== null) {
    const r = parseJson(text);
    if (!r.ok) return [];
    parsed = r.value;
  }
  return t.keyPaths.map((keyPath) => {
    const v = text === null ? undefined : getAt(parsed, keyPath);
    return { path: t.path, keyPath, content: v === undefined ? null : JSON.stringify(v, null, 2) };
  });
}

const snapshotAll = async (host: Host, tracked: Tracked[]) => (await Promise.all(tracked.map((t) => snapshotUnit(host, t)))).flat();

const withKey = (u: Unit, before: string | null, after: string | null): FileChange => ({
  path: u.path,
  ...(u.keyPath ? { keyPath: u.keyPath } : {}),
  before,
  after,
});

export async function ensureBaseline(host: Host, store: HistoryStore, tracked: Tracked[]): Promise<Entry | null> {
  if ((await store.entries()).length > 0) return null;
  const files: FileChange[] = [];
  for (const u of await snapshotAll(host, tracked)) {
    if (u.content !== null) files.push(withKey(u, null, await store.put(u.content)));
  }
  return files.length ? store.append({ source: "baseline", files }) : null;
}

// state keys join keyPath with ".", so a dotted key (e.g. a project path) is ambiguous; match against the parsed tree
const hasKey = (node: unknown, key: string): boolean =>
  typeof node === "object" && node !== null && Object.entries(node).some(([k, v]) => k === key || (key.startsWith(`${k}.`) && hasKey(v, key.slice(k.length + 1))));

// units that listTracked no longer returns because the file is gone
async function missingKnown(host: Host, store: HistoryStore, tracked: Tracked[]): Promise<FileChange[]> {
  const covered = new Set(tracked.flatMap((t) => (t.keyPaths ? t.keyPaths.map((k) => `${t.path}#${k.join(".")}`) : [t.path])));
  const out: FileChange[] = [];
  const parsedCache = new Map<string, unknown | undefined>();
  for (const u of store.knownUnits()) {
    const key = u.keyPath ? `${u.path}#${u.keyPath.join(".")}` : u.path;
    if (covered.has(key)) continue;
    const before = store.known(u.path, u.keyPath);
    const text = await host.read(u.path);
    if (!u.keyPath) {
      if (text === null) out.push({ path: u.path, before, after: null });
      continue;
    }
    if (text !== null) {
      if (!parsedCache.has(u.path)) {
        const r = parseJson(text);
        parsedCache.set(u.path, r.ok ? r.value : undefined);
      }
      const parsed = parsedCache.get(u.path);
      if (parsed === undefined || hasKey(parsed, u.keyPath.join("."))) continue;
    }
    out.push({ path: u.path, keyPath: u.keyPath, before, after: null });
  }
  return out;
}

export async function detectDrift(
  host: Host,
  store: HistoryStore,
  tracked: Tracked[],
  opts: { source?: Source; note?: string } = {},
): Promise<Entry | null> {
  const files: FileChange[] = [];
  for (const u of await snapshotAll(host, tracked)) {
    const before = store.known(u.path, u.keyPath);
    if (u.content === null) {
      if (before !== null) files.push(withKey(u, before, null));
      continue;
    }
    if ((await sha256(u.content)) === before) continue;
    files.push(withKey(u, before, await store.put(u.content)));
  }
  files.push(...(await missingKnown(host, store, tracked)));
  if (!files.length) return null;
  return store.append({ source: opts.source ?? "drift", files, ...(opts.note ? { note: opts.note } : {}) });
}
