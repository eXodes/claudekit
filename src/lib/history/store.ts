import type { Host } from "../platform/host";
import { sha256 } from "./hash";

export type Source = "baseline" | "editor" | "preferences" | "claude" | "drift" | "restore";
export type FileChange = { path: string; keyPath?: string[]; before: string | null; after: string | null };
export type Entry = { id: string; ts: number; source: Source; files: FileChange[]; prompt?: string; note?: string };

export const stateKey = (path: string, keyPath?: string[]) => (keyPath ? `${path}#${JSON.stringify(keyPath)}` : path);

export class HistoryStore {
  private constructor(
    private host: Host,
    private dir: string,
    private state: Record<string, string | null>,
  ) {}

  private chain: Promise<unknown> = Promise.resolve();

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => {});
    return run;
  }

  static async open(host: Host, dir: string): Promise<HistoryStore> {
    const raw = await host.read(`${dir}/state.json`);
    try {
      const state = raw === null ? null : JSON.parse(raw);
      if (state && typeof state === "object" && !Array.isArray(state)) return new HistoryStore(host, dir, state);
    } catch {}
    // missing or corrupt: replay the log so prune never collects current blobs
    const store = new HistoryStore(host, dir, {});
    for (const e of await store.load()) for (const f of e.files) store.state[stateKey(f.path, f.keyPath)] = f.after;
    return store;
  }

  async put(content: string): Promise<string> {
    const hash = await sha256(content);
    const p = `${this.dir}/blobs/${hash}`;
    if ((await this.host.stat(p)) === null) await this.host.write(p, content);
    return hash;
  }

  async get(hash: string): Promise<string> {
    const data = await this.host.read(`${this.dir}/blobs/${hash}`);
    if (data === null) throw new Error(`Missing blob ${hash}`);
    return data;
  }

  append(e: Omit<Entry, "id" | "ts">): Promise<Entry> {
    return this.serial(() => this.appendNow(e));
  }

  private async appendNow(e: Omit<Entry, "id" | "ts">): Promise<Entry> {
    const entry: Entry = { id: crypto.randomUUID(), ts: this.host.now(), ...e };
    await this.host.append(`${this.dir}/log.jsonl`, `${JSON.stringify(entry)}\n`);
    for (const f of entry.files) this.state[stateKey(f.path, f.keyPath)] = f.after;
    await this.saveState();
    return entry;
  }

  async entries(): Promise<Entry[]> {
    return (await this.load()).reverse();
  }

  known(path: string, keyPath?: string[]): string | null {
    return this.state[stateKey(path, keyPath)] ?? null;
  }

  knownUnits(): { path: string; keyPath?: string[] }[] {
    return Object.entries(this.state)
      .filter(([, h]) => h)
      .map(([k]) => {
        for (let i = k.indexOf("#["); i >= 0; i = k.indexOf("#[", i + 1)) {
          try {
            const keyPath = JSON.parse(k.slice(i + 1));
            if (Array.isArray(keyPath)) return { path: k.slice(0, i), keyPath };
          } catch {}
        }
        return { path: k };
      });
  }

  prune(opts: { maxAgeDays?: number; maxEntries?: number }): Promise<number> {
    return this.serial(() => this.pruneNow(opts));
  }

  private async pruneNow(opts: { maxAgeDays?: number; maxEntries?: number }): Promise<number> {
    const all = await this.load();
    let keep = all;
    if (opts.maxAgeDays !== undefined) {
      const cutoff = this.host.now() - opts.maxAgeDays * 86_400_000;
      keep = keep.filter((e) => e.ts >= cutoff);
    }
    if (opts.maxEntries !== undefined) keep = keep.slice(Math.max(0, keep.length - opts.maxEntries));
    if (keep.length !== all.length) {
      await this.replace(`${this.dir}/log.jsonl`, keep.map((e) => `${JSON.stringify(e)}\n`).join(""));
    }
    const live = new Set<string>();
    for (const h of Object.values(this.state)) if (h) live.add(h);
    for (const e of keep) for (const f of e.files) for (const h of [f.before, f.after]) if (h) live.add(h);
    let removed = 0;
    for (const f of await this.host.list(`${this.dir}/blobs`)) {
      if (!f.isFile || live.has(f.name)) continue;
      await this.host.remove(`${this.dir}/blobs/${f.name}`);
      removed++;
    }
    return removed;
  }

  private async load(): Promise<Entry[]> {
    const raw = (await this.host.read(`${this.dir}/log.jsonl`)) ?? "";
    const out: Entry[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line);
        if (e && typeof e.id === "string" && Array.isArray(e.files)) out.push(e);
      } catch {}
    }
    return out;
  }

  private async replace(path: string, data: string) {
    await this.host.write(`${path}.tmp`, data);
    await this.host.rename(`${path}.tmp`, path);
  }

  private saveState() {
    return this.replace(`${this.dir}/state.json`, JSON.stringify(this.state));
  }
}
