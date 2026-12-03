import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryHost, type MemoryHost } from "./support/memory-host";
import { HistoryStore } from "../src/lib/history/store";
import { sha256 } from "../src/lib/history/hash";
import { writeJsonKey, writeText, type Ctx } from "../src/lib/write";
import { detectDrift } from "../src/lib/history/drift";

const P = "/Users/exo/.claude/settings.json";
let host: MemoryHost;
let ctx: Ctx;
const setup = async (files: Record<string, string>, links: Record<string, string> = {}) => {
  host = createMemoryHost(files, links);
  ctx = { host, store: await HistoryStore.open(host, "/app/history") };
};

beforeEach(() => setup({ [P]: '{"a":1,"b":1}\n' }));

it("stale baseHash conflicts and leaves the file", async () => {
  const r = await writeText(ctx, P, "{}", await sha256("old"), "editor");
  expect(r).toMatchObject({
    ok: false,
    reason: "conflict",
    current: '{"a":1,"b":1}\n',
  });
  expect(host.files.get(P)).toBe('{"a":1,"b":1}\n');
  expect(await ctx.store.entries()).toHaveLength(0);
});

it("creates a missing file with null baseHash", async () => {
  const r = await writeText(ctx, "~/new.md", "hi", null, "editor");
  expect(r).toMatchObject({
    ok: true,
    entry: { files: [{ path: "~/new.md", before: null }] },
  });
  expect(host.files.get("/Users/exo/new.md")).toBe("hi");
});

it("null baseHash on an existing file conflicts", async () => {
  expect(await writeText(ctx, P, "{}", null, "editor")).toMatchObject({
    ok: false,
    reason: "conflict",
  });
});

it("invalid JSON is rejected without writing or recording", async () => {
  const r = await writeText(ctx, P, "{nope", await sha256('{"a":1,"b":1}\n'), "editor");
  expect(r).toMatchObject({ ok: false, reason: "invalid" });
  expect(host.files.get(P)).toBe('{"a":1,"b":1}\n');
  expect(await ctx.store.entries()).toHaveLength(0);
});

it("ctx.validate runs after built-in validation", async () => {
  ctx.validate = (_p, t) => (t.includes("bad") ? "bad content" : null);
  const r = await writeText(ctx, "/x/a.md", "bad", null, "editor");
  expect(r).toMatchObject({
    ok: false,
    reason: "invalid",
    message: "bad content",
  });
  expect(host.files.has("/x/a.md")).toBe(false);
});

it("writeJsonKey merges with concurrent edits to other keys", async () => {
  host.files.set(P, '{"a":1,"b":2}\n');
  const r = await writeJsonKey(ctx, P, ["a"], 5, 1, "editor");
  expect(r.ok).toBe(true);
  expect(JSON.parse(host.files.get(P)!)).toEqual({ a: 5, b: 2 });
});

it("writeJsonKey conflicts when the target key changed", async () => {
  host.files.set(P, '{"a":9,"b":1}\n');
  expect(await writeJsonKey(ctx, P, ["a"], 5, 1, "editor")).toMatchObject({
    ok: false,
    reason: "conflict",
  });
  expect(JSON.parse(host.files.get(P)!).a).toBe(9);
});

it("writeJsonKey on invalid current JSON is invalid", async () => {
  host.files.set(P, "{oops");
  expect(await writeJsonKey(ctx, P, ["a"], 5, 1, "editor")).toMatchObject({
    ok: false,
    reason: "invalid",
  });
  expect(host.files.get(P)).toBe("{oops");
});

it("writeJsonKey creates a missing file from {}", async () => {
  const r = await writeJsonKey(ctx, "/n/s.json", ["a", "b"], 1, undefined, "editor");
  expect(r.ok).toBe(true);
  expect(host.files.get("/n/s.json")).toBe('{\n  "a": {\n    "b": 1\n  }\n}\n');
});

it("writes through a symlink via the real path only", async () => {
  const real = "/Users/exo/dotfiles/claude/settings.json";
  await setup({ [real]: '{"a":1}\n' }, { [P]: real });
  const writes: string[] = [];
  const renames: [string, string][] = [];
  const w = host.write,
    r = host.rename;
  host.write = (p, d) => (writes.push(p), w(p, d));
  host.rename = (a, b) => (renames.push([a, b]), r(a, b));
  const res = await writeJsonKey(ctx, P, ["a"], 2, 1, "editor");
  expect(res.ok).toBe(true);
  expect(renames.filter(([a]) => !a.startsWith("/app/"))).toEqual([[`${real}.claudekit-tmp`, real]]);
  expect(writes.filter((p) => !p.startsWith("/app/"))).toEqual([`${real}.claudekit-tmp`]);
  expect(JSON.parse(host.files.get(real)!)).toEqual({ a: 2 });
});

it("dangling symlink fails with io and writes nothing", async () => {
  host.realpath = async () => {
    throw new Error("ENOENT");
  };
  host.stat = async () => ({ size: 0, mtimeMs: 0, isDir: false, isLink: true });
  const before = new Map(host.files);
  expect(await writeText(ctx, P, "{}", null, "editor")).toMatchObject({
    ok: false,
    reason: "io",
  });
  expect(host.files).toEqual(before);
});

it("non-object ancestor changed outside conflicts", async () => {
  host.files.set(P, '{"a":"str"}\n');
  expect(await writeJsonKey(ctx, P, ["a", "x"], 1, undefined, "editor")).toMatchObject({
    ok: false,
    reason: "conflict",
  });
  host.files.set(P, '{"a":[1]}\n');
  expect(await writeJsonKey(ctx, P, ["a", "x"], 1, undefined, "editor")).toMatchObject({
    ok: false,
    reason: "conflict",
  });
  expect(host.files.get(P)).toBe('{"a":[1]}\n');
});

it("concurrent writes to different keys of one file both land", async () => {
  const [x, y] = await Promise.all([
    writeJsonKey(ctx, P, ["a"], 5, 1, "editor"),
    writeJsonKey(ctx, P, ["b"], 6, 1, "editor"),
  ]);
  expect([x.ok, y.ok]).toEqual([true, true]);
  expect(JSON.parse(host.files.get(P)!)).toEqual({ a: 5, b: 6 });
});

it("success on an unkeyed file records a whole-file change without keyPath", async () => {
  const before = '{"a":1,"b":1}\n';
  const r = await writeJsonKey(ctx, P, ["a"], 5, 1, "preferences", {
    prompt: "p",
  });
  if (!r.ok) throw new Error(r.message);
  expect(r.entry).toMatchObject({ source: "preferences", prompt: "p" });
  expect(r.entry.files[0]).toEqual({
    path: P,
    before: await sha256(before),
    after: await sha256(host.files.get(P)!),
  });
  expect(await ctx.store.get(r.entry.files[0].before!)).toBe(before);
  expect(await ctx.store.entries()).toHaveLength(1);
});

it("rename failure reports io, removes temp, records nothing", async () => {
  host.rename = async () => {
    throw new Error("boom");
  };
  const r = await writeText(ctx, P, "{}", await sha256('{"a":1,"b":1}\n'), "editor");
  expect(r).toMatchObject({ ok: false, reason: "io", message: "boom" });
  expect(host.files.get(P)).toBe('{"a":1,"b":1}\n');
  expect(host.files.has(`${P}.claudekit-tmp`)).toBe(false);
  expect(await ctx.store.entries()).toHaveLength(0);
});

it("record:false writes but returns the change instead of appending", async () => {
  const r = await writeText(ctx, P, "{}", await sha256('{"a":1,"b":1}\n'), "restore", { record: false });
  expect(r).toMatchObject({ ok: true, change: { path: P, before: await sha256('{"a":1,"b":1}\n'), after: await sha256("{}") } });
  expect(host.files.get(P)).toBe("{}");
  expect(await ctx.store.entries()).toHaveLength(0);
  const k = await writeJsonKey(ctx, P, ["a"], 2, undefined, "restore", { record: false });
  expect(k).toMatchObject({ ok: true, change: { path: P } });
  expect(k.ok && k.change.keyPath).toBeUndefined();
  expect(await ctx.store.entries()).toHaveLength(0);
});

describe("keyed files", () => {
  const CJ = "/Users/exo/.claude.json";
  const units = [["mcpServers"], ["theme"]];
  const keyed = async () => {
    await setup({ [CJ]: JSON.stringify({ theme: "dark", mcpServers: { a: { x: 1 } }, account: "secret" }, null, 2) + "\n" });
    ctx.keyedUnits = (p) => (p === CJ ? units : undefined);
  };

  it("records the covering unit in drift format and never stores the whole file", async () => {
    await keyed();
    const r = await writeJsonKey(ctx, CJ, ["mcpServers", "a", "x"], 2, 1, "editor");
    if (!r.ok) throw new Error(r.message);
    const f = r.entry.files[0];
    expect(f.keyPath).toEqual(["mcpServers"]);
    expect(f.before).toBe(await sha256(JSON.stringify({ a: { x: 1 } }, null, 2)));
    expect(f.after).toBe(await sha256(JSON.stringify({ a: { x: 2 } }, null, 2)));
    for (const h of await host.list("/app/history/blobs")) expect(await ctx.store.get(h.name)).not.toContain("secret");
  });

  it("is not seen as drift afterwards", async () => {
    await keyed();
    await ctx.store.append({ source: "baseline", files: [{ path: CJ, keyPath: ["mcpServers"], before: null, after: await ctx.store.put(JSON.stringify({ a: { x: 1 } }, null, 2)) }, { path: CJ, keyPath: ["theme"], before: null, after: await ctx.store.put('"dark"') }] });
    await writeJsonKey(ctx, CJ, ["mcpServers", "a", "x"], 2, 1, "editor");
    const t = [{ path: CJ, layer: "global" as const, mode: "json" as const, keyPaths: units }];
    expect(await detectDrift(host, ctx.store, t)).toBeNull();
  });

  it("refuses a whole-file write to a keyed file and stores nothing", async () => {
    await keyed();
    const text = host.files.get(CJ)!;
    expect(await writeText(ctx, CJ, "{}", await sha256(text), "editor")).toMatchObject({ ok: false, reason: "invalid" });
    expect(await writeText(ctx, CJ, "{}", await sha256(text), "restore", { record: false })).toMatchObject({ ok: false, reason: "invalid" });
    expect(host.files.get(CJ)).toBe(text);
    expect(await host.list("/app/history/blobs")).toEqual([]);
  });

  it("refuses writes outside tracked units", async () => {
    await keyed();
    const before = host.files.get(CJ);
    expect(await writeJsonKey(ctx, CJ, ["account"], "x", "secret", "editor")).toMatchObject({ ok: false, reason: "invalid" });
    expect(host.files.get(CJ)).toBe(before);
    expect(await ctx.store.entries()).toHaveLength(0);
  });

  it("record:false returns the unit change", async () => {
    await keyed();
    const r = await writeJsonKey(ctx, CJ, ["theme"], "light", "dark", "restore", { record: false });
    expect(r).toMatchObject({ ok: true, change: { keyPath: ["theme"], before: await sha256('"dark"'), after: await sha256('"light"') } });
  });
});

it("copies an existing target to the temp file before writing, so its mode is kept", async () => {
  host.files.set(P, '{"a":1}\n');
  const calls: string[] = [];
  const [c, w] = [host.copy, host.write];
  host.copy = (a, b) => (calls.push(`copy ${a} ${b}`), c(a, b));
  host.write = (p, d) => (calls.push(`write ${p}`), w(p, d));
  expect((await writeJsonKey(ctx, P, ["a"], 2, 1, "editor")).ok).toBe(true);
  const T = `${P}.claudekit-tmp`;
  expect(calls.filter((x) => !x.includes(" /app/"))).toEqual([`copy ${P} ${T}`, `write ${T}`]);
  calls.length = 0;
  expect((await writeText(ctx, "/n/new.md", "x", null, "editor")).ok).toBe(true);
  expect(calls.filter((x) => !x.includes(" /app/"))).toEqual(["write /n/new.md.claudekit-tmp"]);
});

it("writes a key inside an array, such as one hook entry", async () => {
  const hook = { matcher: "Bash", hooks: [{ type: "command", command: "a" }] };
  await setup({ [P]: JSON.stringify({ hooks: { PreToolUse: [hook] } }) });
  const next = { ...hook, matcher: "Edit" };
  const r = await writeJsonKey(ctx, P, ["hooks", "PreToolUse", "0"], next, hook, "editor");
  expect(r.ok).toBe(true);
  expect(JSON.parse(host.files.get(P)!)).toEqual({ hooks: { PreToolUse: [next] } });
  expect(await writeJsonKey(ctx, P, ["hooks", "PreToolUse", "x"], 1, undefined, "editor")).toMatchObject({ ok: false, reason: "conflict" });
});
