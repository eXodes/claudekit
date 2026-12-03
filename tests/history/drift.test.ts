import { describe, expect, it } from "vitest";
import { detectDrift, ensureBaseline, snapshotUnit } from "../../src/lib/history/drift";
import { HistoryStore } from "../../src/lib/history/store";
import { sha256 } from "../../src/lib/history/hash";
import type { Tracked } from "../../src/lib/scan/tracked";
import { createMemoryHost } from "../support/memory-host";

const S = "/Users/exo/.claude/settings.json";
const CJ = "/Users/exo/.claude.json";
const settings: Tracked = { path: S, layer: "global", mode: "json" };
const cj: Tracked = { path: CJ, layer: "global", mode: "json", keyPaths: [["mcpServers"], ["theme"]] };

const setup = async (files: Record<string, string>, tracked: Tracked[] = [settings, cj]) => {
  const host = createMemoryHost(files);
  const store = await HistoryStore.open(host, "/data");
  return { host, store, tracked };
};

describe("snapshotUnit", () => {
  it("returns whole-file text, null when missing", async () => {
    const { host } = await setup({ [S]: "{}" });
    expect(await snapshotUnit(host, settings)).toEqual([{ path: S, content: "{}" }]);
    expect(await snapshotUnit(host, { ...settings, path: "/nope" })).toEqual([{ path: "/nope", content: null }]);
  });

  it("returns one unit per keyPath, null for absent keys, nothing for invalid JSON", async () => {
    const { host } = await setup({ [CJ]: JSON.stringify({ mcpServers: { a: 1 }, numStartups: 3 }) });
    expect(await snapshotUnit(host, cj)).toEqual([
      { path: CJ, keyPath: ["mcpServers"], content: JSON.stringify({ a: 1 }, null, 2) },
      { path: CJ, keyPath: ["theme"], content: null },
    ]);
    host.files.set(CJ, '{"mcpServers": ');
    expect(await snapshotUnit(host, cj)).toEqual([]);
  });
});

describe("ensureBaseline", () => {
  it("records once, then never again", async () => {
    const { host, store, tracked } = await setup({ [S]: "{}", [CJ]: JSON.stringify({ mcpServers: {} }) });
    const e = await ensureBaseline(host, store, tracked);
    expect(e?.source).toBe("baseline");
    expect(e?.files.map((f) => [f.path, f.keyPath, f.before])).toEqual([
      [S, undefined, null],
      [CJ, ["mcpServers"], null],
    ]);
    expect(store.known(S)).toBe(await sha256("{}"));
    host.files.set(S, '{"a":1}');
    expect(await ensureBaseline(host, store, tracked)).toBeNull();
    expect(await store.entries()).toHaveLength(1);
  });
});

describe("detectDrift", () => {
  it("returns null when nothing changed", async () => {
    const { host, store, tracked } = await setup({ [S]: "{}" });
    await ensureBaseline(host, store, tracked);
    expect(await detectDrift(host, store, tracked)).toBeNull();
  });

  it("records an edit as one drift entry with before/after", async () => {
    const { host, store, tracked } = await setup({ [S]: "{}" });
    await ensureBaseline(host, store, tracked);
    host.files.set(S, '{"a":1}');
    const e = await detectDrift(host, store, tracked);
    expect(e?.source).toBe("drift");
    expect(e?.files).toEqual([{ path: S, before: await sha256("{}"), after: await sha256('{"a":1}') }]);
    expect(await store.get(e!.files[0].after!)).toBe('{"a":1}');
    expect(await detectDrift(host, store, tracked)).toBeNull();
  });

  it("deleted file gives after: null", async () => {
    const { host, store, tracked } = await setup({ [S]: "{}" });
    await ensureBaseline(host, store, tracked);
    host.files.delete(S);
    const e = await detectDrift(host, store, tracked);
    expect(e?.files).toEqual([{ path: S, before: await sha256("{}"), after: null }]);
    expect(await detectDrift(host, store, tracked)).toBeNull();
  });

  it("new file gives before: null", async () => {
    const { host, store, tracked } = await setup({});
    await ensureBaseline(host, store, tracked);
    host.files.set(S, "{}");
    const e = await detectDrift(host, store, tracked);
    expect(e?.files).toEqual([{ path: S, before: null, after: await sha256("{}") }]);
  });

  it("a missing tracked file that was never seen is not drift", async () => {
    const { host, store, tracked } = await setup({});
    expect(await detectDrift(host, store, tracked)).toBeNull();
  });

  it("ignores non-config keys of ~/.claude.json, catches mcpServers", async () => {
    const { host, store, tracked } = await setup({ [CJ]: JSON.stringify({ mcpServers: {}, numStartups: 1 }) }, [cj]);
    await ensureBaseline(host, store, tracked);
    host.files.set(CJ, JSON.stringify({ mcpServers: {}, numStartups: 2 }));
    expect(await detectDrift(host, store, tracked)).toBeNull();
    host.files.set(CJ, JSON.stringify({ mcpServers: { x: { command: "y" } }, numStartups: 2 }));
    const e = await detectDrift(host, store, tracked);
    expect(e?.files).toHaveLength(1);
    expect(e?.files[0].keyPath).toEqual(["mcpServers"]);
  });

  it("invalid JSON in a keyed file produces no drift, and recovery is compared normally", async () => {
    const { host, store, tracked } = await setup({ [CJ]: JSON.stringify({ mcpServers: { a: 1 } }) }, [cj]);
    await ensureBaseline(host, store, tracked);
    host.files.set(CJ, '{"mcpServers": {');
    expect(await detectDrift(host, store, tracked)).toBeNull();
    host.files.set(CJ, JSON.stringify({ mcpServers: { a: 1 } }));
    expect(await detectDrift(host, store, tracked)).toBeNull();
  });

  it("honors source and note options", async () => {
    const { host, store, tracked } = await setup({ [S]: "{}" });
    await ensureBaseline(host, store, tracked);
    host.files.set(S, "{ }");
    const e = await detectDrift(host, store, tracked, { source: "editor", note: "cli" });
    expect(e?.source).toBe("editor");
    expect(e?.note).toBe("cli");
  });

  it("detects deletion of a previously known file no longer in tracked", async () => {
    const { host, store, tracked } = await setup({ [S]: "{}" });
    await ensureBaseline(host, store, tracked);
    host.files.delete(S);
    const e = await detectDrift(host, store, []);
    expect(e?.files).toEqual([{ path: S, before: await sha256("{}"), after: null }]);
    expect(await detectDrift(host, store, [])).toBeNull();
  });

  it("detects removal of an untracked keyed unit, skips invalid JSON, keeps dotted keys", async () => {
    const key = ["projects", "/a/b.c", "mcpServers"];
    const json = (v: unknown) => JSON.stringify(v);
    const t: Tracked = { ...cj, keyPaths: [key, ["theme"]] };
    const { host, store } = await setup({ [CJ]: json({ theme: "x", projects: { "/a/b.c": { mcpServers: { a: 1 } } } }) }, [t]);
    await ensureBaseline(host, store, [t]);
    expect(await detectDrift(host, store, [])).toBeNull();
    host.files.set(CJ, '{"theme": ');
    expect(await detectDrift(host, store, [])).toBeNull();
    host.files.set(CJ, json({ projects: { "/a/b.c": { mcpServers: { a: 1 } } } }));
    expect((await detectDrift(host, store, []))?.files.map((f) => [f.keyPath, f.after])).toEqual([[["theme"], null]]);
    host.files.delete(CJ);
    expect((await detectDrift(host, store, []))?.files.map((f) => f.after)).toEqual([null]);
  });

  it("reports a deleted dotted-path key with its exact keyPath", async () => {
    const key = ["projects", "/a/b.c", "mcpServers"];
    const t: Tracked = { ...cj, keyPaths: [key] };
    const { host, store } = await setup({ [CJ]: JSON.stringify({ projects: { "/a/b.c": { mcpServers: { a: 1 } } } }) }, [t]);
    await ensureBaseline(host, store, [t]);
    host.files.set(CJ, JSON.stringify({ projects: { "/a/b.c": {} } }));
    const e = await detectDrift(host, store, []);
    expect(e?.files.map((f) => [f.keyPath, f.after])).toEqual([[key, null]]);
  });
});

describe("scope", () => {
  it("does not record a deleted file that is no longer tracked", async () => {
    const P = "/work/p/CLAUDE.md";
    const { host, store } = await setup({ [P]: "x" });
    await store.append({ source: "baseline", files: [{ path: P, before: null, after: await store.put("x") }] });
    host.files.delete(P);
    const scope = { tracks: (p: string) => !p.startsWith("/work/p/") };
    expect(await detectDrift(host, store, [], { scope })).toBeNull();
    expect(await detectDrift(host, store, [])).toMatchObject({ files: [{ path: P, after: null }] });
  });
});
