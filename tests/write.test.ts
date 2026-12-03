import { beforeEach, expect, it } from "vitest";
import { createMemoryHost, type MemoryHost } from "./support/memory-host";
import { HistoryStore } from "../src/lib/history/store";
import { sha256 } from "../src/lib/history/hash";
import { writeJsonKey, writeText, type Ctx } from "../src/lib/write";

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
  expect(r).toMatchObject({ ok: false, reason: "conflict", current: '{"a":1,"b":1}\n' });
  expect(host.files.get(P)).toBe('{"a":1,"b":1}\n');
  expect(await ctx.store.entries()).toHaveLength(0);
});

it("creates a missing file with null baseHash", async () => {
  const r = await writeText(ctx, "~/new.md", "hi", null, "editor");
  expect(r).toMatchObject({ ok: true, entry: { files: [{ path: "~/new.md", before: null }] } });
  expect(host.files.get("/Users/exo/new.md")).toBe("hi");
});

it("null baseHash on an existing file conflicts", async () => {
  expect(await writeText(ctx, P, "{}", null, "editor")).toMatchObject({ ok: false, reason: "conflict" });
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
  expect(r).toMatchObject({ ok: false, reason: "invalid", message: "bad content" });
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
  expect(await writeJsonKey(ctx, P, ["a"], 5, 1, "editor")).toMatchObject({ ok: false, reason: "conflict" });
  expect(JSON.parse(host.files.get(P)!).a).toBe(9);
});

it("writeJsonKey on invalid current JSON is invalid", async () => {
  host.files.set(P, "{oops");
  expect(await writeJsonKey(ctx, P, ["a"], 5, 1, "editor")).toMatchObject({ ok: false, reason: "invalid" });
  expect(host.files.get(P)).toBe("{oops");
});

it("writeJsonKey creates a missing file from {}", async () => {
  const r = await writeJsonKey(ctx, "/n/s.json", ["a", "b"], 1, undefined, "editor");
  expect(r.ok).toBe(true);
  expect(host.files.get("/n/s.json")).toBe('{\n  "a": {\n    "b": 1\n  }\n}\n');
});

it("writes through a symlink without replacing it", async () => {
  await setup({ "/Users/exo/dotfiles/claude/settings.json": '{"a":1}\n' }, { [P]: "/Users/exo/dotfiles/claude/settings.json" });
  const r = await writeJsonKey(ctx, P, ["a"], 2, 1, "editor");
  expect(r.ok).toBe(true);
  expect(await host.realpath(P)).toBe("/Users/exo/dotfiles/claude/settings.json");
  expect(JSON.parse(host.files.get("/Users/exo/dotfiles/claude/settings.json")!)).toEqual({ a: 2 });
  expect([...host.files.keys()].some((k) => k.endsWith(".claudekit-tmp"))).toBe(false);
});

it("success records hashes, source, path and keyPath", async () => {
  const before = '{"a":1,"b":1}\n';
  const r = await writeJsonKey(ctx, P, ["a"], 5, 1, "preferences", { prompt: "p" });
  if (!r.ok) throw new Error(r.message);
  expect(r.entry).toMatchObject({ source: "preferences", prompt: "p" });
  expect(r.entry.files[0]).toEqual({ path: P, keyPath: ["a"], before: await sha256(before), after: await sha256(host.files.get(P)!) });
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
