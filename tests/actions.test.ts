import { describe, expect, it } from "vitest";
import { availableActions, disabledDesktopServers, runAction, shellQuote } from "../src/lib/actions";
import { HistoryStore } from "../src/lib/history/store";
import type { Ctx } from "../src/lib/write";
import type { Item } from "../src/lib/scan/model";
import type { Tracked } from "../src/lib/scan/tracked";
import { createMemoryHost } from "./support/memory-host";

const H = "/Users/exo";
const CJ = `${H}/.claude.json`;
const DC = `${H}/Library/Application Support/Claude/claude_desktop_config.json`;
const STASH = `${H}/Library/Application Support/ClaudeKit/desktop-mcp-disabled.json`;
const GS = `${H}/.claude/settings.json`;
const PRJ = "/work/app";

const item = (o: Partial<Item>): Item => ({
  id: "x", kind: "setting", name: "n", layer: "global", file: GS, value: null, readonly: false, ...o,
});
const setup = async (files: Record<string, string>, handlers = {}) => {
  const host = createMemoryHost(files, {}, handlers);
  const ctx: Ctx = {
    host,
    store: await HistoryStore.open(host, "/app/history"),
    keyedUnits: (p) => (p === CJ ? [["mcpServers"], ["projects"]] : p === DC ? [["mcpServers"]] : undefined),
  };
  return { host, ctx };
};
const json = (host: { files: Map<string, string> }, p: string) => JSON.parse(host.files.get(p)!);

const plugin = (layer: Item["layer"], on: boolean, project?: string): Item =>
  item({ kind: "plugin", name: "p@m", layer, ...(project ? { project } : {}), file: layer === "global" ? GS : `${PRJ}/.claude/settings.json`, keyPath: ["enabledPlugins", "p@m"], value: on });

describe("availableActions", () => {
  it("is empty for readonly, managed, plugin-provided, extension and error items", () => {
    expect(availableActions(plugin("global", true))).toContain("disable");
    expect(availableActions({ ...plugin("global", true), readonly: true })).toEqual([]);
    expect(availableActions(item({ kind: "mcp", layer: "managed", keyPath: ["mcpServers", "a"] }))).toEqual([]);
    expect(availableActions(item({ kind: "skill", fromPlugin: "p@m", file: "/x/skills/a/SKILL.md" }))).toEqual([]);
    expect(availableActions(item({ kind: "extension", layer: "desktop" }))).toEqual([]);
    expect(availableActions({ ...plugin("global", true), error: "bad" })).toEqual([]);
  });

  it("returns [] for UNVERIFIED routes: user/local mcp toggle is absent, agents have no off-switch", () => {
    const u = item({ kind: "mcp", file: CJ, keyPath: ["mcpServers", "a"] });
    expect(availableActions(u)).toEqual(["add", "remove"]);
    expect(availableActions(item({ kind: "agent", file: `${H}/.claude/agents/a.md` }))).toEqual(["remove"]);
    expect(availableActions(item({ kind: "setting" }))).toEqual([]);
  });
});

describe("plugins", () => {
  it("disable runs the scoped CLI and records drift as editor with the command as note", async () => {
    const cmd = "claude plugin disable --scope user -- 'p@m'";
    const { host, ctx } = await setup({ [GS]: '{"enabledPlugins":{"p@m":true}}\n' });
    const tracked: Tracked[] = [{ path: GS, layer: "global", mode: "json" }];
    await ctx.store.append({ source: "baseline", files: [{ path: GS, before: null, after: await ctx.store.put('{"enabledPlugins":{"p@m":true}}\n') }] });
    host.exec = async (c) => {
      host.execs.push(c);
      host.files.set(GS, '{"enabledPlugins":{"p@m":false}}\n');
      return { stdout: "", stderr: "", code: 0 };
    };
    const r = await runAction(ctx, plugin("global", true), "disable", undefined, tracked);
    expect(host.execs).toEqual([cmd]);
    expect(r).toMatchObject({ ok: true, entry: { source: "editor", note: cmd } });
    expect((await ctx.store.entries())[0].note).toBe(cmd);
  });

  it("project scope uses --scope project and the project as cwd; project-local uses local", async () => {
    const { host, ctx } = await setup({});
    const cwds: (string | undefined)[] = [];
    host.exec = async (c, cwd) => (host.execs.push(c), cwds.push(cwd), { stdout: "", stderr: "", code: 0 });
    await runAction(ctx, plugin("project-shared", false, PRJ), "enable", undefined, []);
    await runAction(ctx, plugin("project-local", false, PRJ), "enable", undefined, []);
    expect(host.execs).toEqual(["claude plugin enable --scope project -- 'p@m'", "claude plugin enable --scope local -- 'p@m'"]);
    expect(cwds).toEqual([PRJ, PRJ]);
  });

  it("non-zero exit fails with stderr and records nothing", async () => {
    const cmd = "claude plugin enable --scope user -- 'p@m'";
    const { ctx } = await setup({ [GS]: "{}" }, { [cmd]: { stdout: "", stderr: "already enabled", code: 1 } });
    const r = await runAction(ctx, plugin("global", false), "enable", undefined, [{ path: GS, layer: "global", mode: "json" }]);
    expect(r).toEqual({ ok: false, reason: "io", message: "already enabled" });
    expect(await ctx.store.entries()).toHaveLength(0);
  });

  it("add installs by input.name and remove uninstalls; add without name is invalid", async () => {
    const { host, ctx } = await setup({});
    expect(await runAction(ctx, plugin("global", true), "add", {}, [])).toMatchObject({ ok: false, reason: "invalid" });
    await runAction(ctx, plugin("global", true), "add", { name: "q@m" }, []);
    await runAction(ctx, plugin("global", true), "remove", undefined, []);
    expect(host.execs).toEqual(["claude plugin install --scope user -- 'q@m'", "claude plugin uninstall --scope user -y -- 'p@m'"]);
  });

  it("shell-quotes names containing a quote and a space", async () => {
    expect(shellQuote("a b'c")).toBe(`'a b'\\''c'`);
    const { host, ctx } = await setup({});
    const r = await runAction(ctx, plugin("global", true), "add", { name: "x y'; rm -rf ~ #" }, []);
    expect(r).toMatchObject({ ok: false, reason: "invalid" });
    expect(host.execs).toEqual([]);
  });
});

describe("skills, agents, commands", () => {
  it("disable patches skillOverrides in the layer's settings file, preserving other keys", async () => {
    const { host, ctx } = await setup({ [GS]: '{"theme":"x"}\n' });
    const i = item({ kind: "skill", name: "sk", file: `${H}/.claude/skills/sk/SKILL.md` });
    const r = await runAction(ctx, i, "disable");
    expect(r).toMatchObject({ ok: true, entry: { source: "editor" } });
    expect(json(host, GS)).toEqual({ theme: "x", skillOverrides: { sk: "off" } });
    await runAction(ctx, i, "enable");
    expect(json(host, GS).skillOverrides.sk).toBe("on");
    expect(host.execs).toEqual([]);
  });

  it("project skill writes the project's settings.json", async () => {
    const { host, ctx } = await setup({});
    const i = item({ kind: "skill", name: "sk", layer: "project-shared", project: PRJ, file: `${PRJ}/.claude/skills/sk/SKILL.md` });
    await runAction(ctx, i, "disable");
    expect(json(host, `${PRJ}/.claude/settings.json`)).toEqual({ skillOverrides: { sk: "off" } });
  });

  it("remove trashes the whole skill folder and records the removal", async () => {
    const f = `${H}/.claude/skills/sk/SKILL.md`;
    const { host, ctx } = await setup({ [f]: "# hi", [`${H}/.claude/skills/sk/ref.md`]: "r" });
    const r = await runAction(ctx, item({ kind: "skill", name: "sk", file: f }), "remove");
    expect(host.trashed).toEqual([`${H}/.claude/skills/sk`]);
    expect(host.files.has(f)).toBe(false);
    expect(r).toMatchObject({ ok: true, entry: { source: "editor", note: `removed ${H}/.claude/skills/sk`, files: [{ path: f, after: null }] } });
  });

  it("remove of an agent trashes just the file", async () => {
    const f = `${H}/.claude/agents/a.md`;
    const { host, ctx } = await setup({ [f]: "x" });
    await runAction(ctx, item({ kind: "agent", name: "a", file: f }), "remove");
    expect(host.trashed).toEqual([f]);
  });

  it("enable on an agent is rejected", async () => {
    const { ctx } = await setup({});
    expect(await runAction(ctx, item({ kind: "agent", file: `${H}/.claude/agents/a.md` }), "enable")).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("project .mcp.json servers", () => {
  const srv = item({ kind: "mcp", name: "s1", layer: "project-shared", project: PRJ, file: `${PRJ}/.mcp.json`, keyPath: ["mcpServers", "s1"], value: {} });
  const LS = `${PRJ}/.claude/settings.local.json`;

  it("disable adds to disabledMcpjsonServers and removes from enabled", async () => {
    const { host, ctx } = await setup({ [LS]: '{"enabledMcpjsonServers":["s1","s2"]}\n' });
    const r = await runAction(ctx, srv, "disable");
    expect(r.ok).toBe(true);
    expect(json(host, LS)).toEqual({ enabledMcpjsonServers: ["s2"], disabledMcpjsonServers: ["s1"] });
    expect(await ctx.store.entries()).toHaveLength(1);
  });

  it("enable is the mirror and a no-op when already enabled", async () => {
    const { host, ctx } = await setup({ [LS]: '{"disabledMcpjsonServers":["s1"]}\n' });
    await runAction(ctx, srv, "enable");
    expect(json(host, LS)).toEqual({ disabledMcpjsonServers: [], enabledMcpjsonServers: ["s1"] });
    expect(await runAction(ctx, srv, "enable")).toEqual({ ok: true, entry: null });
  });

  it("add and remove use the project-scoped CLI with quoted JSON", async () => {
    const { host, ctx } = await setup({});
    await runAction(ctx, srv, "add", { name: "it_s", json: '{"command":"x y\'z"}' }, []);
    await runAction(ctx, { ...srv, name: "-h" }, "remove", undefined, []);
    expect(host.execs).toEqual([`claude mcp add-json --scope project -- 'it_s' '{"command":"x y'\\''z"}'`, "claude mcp remove --scope project -- '-h'"]);
  });

  it("add rejects option-like and quote/space names before running anything", async () => {
    const { host, ctx } = await setup({});
    for (const name of ["-h", "--scope", "a b", "it's", ""])
      expect(await runAction(ctx, srv, "add", { name, json: "{}" }, [])).toMatchObject({ ok: false, reason: "invalid" });
    expect(host.execs).toEqual([]);
  });

  it("plugin add rejects leading dash and missing marketplace", async () => {
    const { host, ctx } = await setup({});
    for (const name of ["-x@m", "plain"])
      expect(await runAction(ctx, plugin("global", true), "add", { name }, [])).toMatchObject({ ok: false, reason: "invalid" });
    expect(host.execs).toEqual([]);
  });

  it("CLI routes require tracked and run nothing without it", async () => {
    const { host, ctx } = await setup({});
    expect(await runAction(ctx, srv, "remove")).toMatchObject({ ok: false, reason: "invalid" });
    expect(await runAction(ctx, plugin("global", true), "disable")).toMatchObject({ ok: false, reason: "invalid" });
    expect(host.execs).toEqual([]);
  });

  it("drift after a CLI run only covers files the command can touch", async () => {
    const { host, ctx } = await setup({ [GS]: "{}", [`${PRJ}/.mcp.json`]: "{}" });
    const tr: Tracked[] = [{ path: GS, layer: "global", mode: "json" }, { path: `${PRJ}/.mcp.json`, layer: "project-shared", project: PRJ, mode: "json" }];
    host.exec = async () => (host.files.set(GS, '{"x":1}'), host.files.set(`${PRJ}/.mcp.json`, '{"y":1}'), { stdout: "", stderr: "", code: 0 });
    const r = await runAction(ctx, srv, "remove", undefined, tr);
    expect(r).toMatchObject({ ok: true, entry: { files: [{ path: `${PRJ}/.mcp.json` }] } });
    expect((r as { entry: { files: unknown[] } }).entry.files).toHaveLength(1);
  });

  it("add rejects non-object json", async () => {
    const { ctx } = await setup({});
    expect(await runAction(ctx, srv, "add", { name: "a", json: "[1]" }, [])).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("user/local mcp", () => {
  it("remove uses --scope user or local with the project cwd; enable/disable refused", async () => {
    const { host, ctx } = await setup({});
    const cwds: (string | undefined)[] = [];
    host.exec = async (c, cwd) => (host.execs.push(c), cwds.push(cwd), { stdout: "", stderr: "", code: 0 });
    const user = item({ kind: "mcp", name: "u", file: CJ, keyPath: ["mcpServers", "u"] });
    const local = item({ kind: "mcp", name: "l", layer: "project-local", project: PRJ, file: CJ, keyPath: ["projects", PRJ, "mcpServers", "l"] });
    await runAction(ctx, user, "remove", undefined, []);
    await runAction(ctx, local, "remove", undefined, []);
    expect(host.execs).toEqual(["claude mcp remove --scope user -- 'u'", "claude mcp remove --scope local -- 'l'"]);
    expect(cwds).toEqual([undefined, PRJ]);
    expect(await runAction(ctx, user, "disable")).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("desktop mcp", () => {
  const live = (name: string, value: unknown): Item => item({ kind: "mcp", name, layer: "desktop", file: DC, keyPath: ["mcpServers", name], value });
  const cfg = '{\n  "preferences": {"a":1},\n  "mcpServers": {"a": {"command":"x"}, "b": {"command":"y"}}\n}\n';

  it("remove deletes only that key path", async () => {
    const { host, ctx } = await setup({ [DC]: cfg });
    const r = await runAction(ctx, live("a", { command: "x" }), "remove");
    expect(r).toMatchObject({ ok: true, message: "Restart Claude Desktop to apply" });
    expect(json(host, DC)).toEqual({ preferences: { a: 1 }, mcpServers: { b: { command: "y" } } });
    expect(host.files.has(STASH)).toBe(false);
  });

  it("disable stashes the entry; disabledDesktopServers lists it; enable restores and clears it", async () => {
    const { host, ctx } = await setup({ [DC]: cfg });
    const r = await runAction(ctx, live("a", { command: "x" }), "disable");
    expect(r).toMatchObject({ ok: true, message: "Restart Claude Desktop to apply" });
    expect(json(host, DC).mcpServers).toEqual({ b: { command: "y" } });
    expect(json(host, STASH)).toEqual({ a: { command: "x" } });
    const [d] = await disabledDesktopServers(host);
    expect(d).toMatchObject({ kind: "mcp", name: "a", layer: "desktop", readonly: false, disabled: true, value: { command: "x" } });
    expect(availableActions(d)).toEqual(["enable", "remove"]);
    expect(await runAction(ctx, d, "enable")).toMatchObject({ ok: true });
    expect(json(host, DC).mcpServers).toEqual({ b: { command: "y" }, a: { command: "x" } });
    expect(json(host, STASH)).toEqual({});
    expect(await disabledDesktopServers(host)).toEqual([]);
  });

  it("disable refuses to overwrite an existing stash entry", async () => {
    const { host, ctx } = await setup({ [DC]: cfg, [STASH]: '{"a":{"command":"orig"}}' });
    const r = await runAction(ctx, live("a", { command: "x" }), "disable");
    expect(r).toMatchObject({ ok: false, reason: "conflict" });
    expect(json(host, STASH)).toEqual({ a: { command: "orig" } });
    expect(json(host, DC).mcpServers.a).toEqual({ command: "x" });
  });

  it("stash writes go through tmp + rename", async () => {
    const { host, ctx } = await setup({ [DC]: cfg });
    const writes: string[] = [];
    const w = host.write;
    host.write = async (p, d) => (writes.push(p), w(p, d));
    await runAction(ctx, live("a", { command: "x" }), "disable");
    expect(writes).toContain(`${STASH}.tmp`);
    expect(writes).not.toContain(STASH);
    expect(host.files.has(`${STASH}.tmp`)).toBe(false);
  });

  it("a corrupt stash surfaces as one error item and blocks disable", async () => {
    const { host, ctx } = await setup({ [DC]: cfg, [STASH]: "{oops" });
    const items = await disabledDesktopServers(host);
    expect(items).toHaveLength(1);
    expect(items[0].error).toBeTruthy();
    expect(availableActions(items[0])).toEqual([]);
    expect(await runAction(ctx, live("a", { command: "x" }), "disable")).toMatchObject({ ok: false, reason: "io" });
  });

  it("a failed config write rolls the stash back", async () => {
    const { host, ctx } = await setup({ [DC]: cfg });
    const r = await runAction(ctx, live("a", { command: "changed" }), "disable");
    expect(r).toMatchObject({ ok: false, reason: "conflict" });
    expect(json(host, STASH)).toEqual({});
  });

  it("add writes input.json under mcpServers; remove of a disabled server only clears the stash", async () => {
    const { host, ctx } = await setup({ [DC]: cfg, [STASH]: '{"z":{"command":"q"}}' });
    await runAction(ctx, live("a", {}), "add", { name: "n", json: '{"command":"n"}' });
    expect(json(host, DC).mcpServers.n).toEqual({ command: "n" });
    const [d] = await disabledDesktopServers(host);
    expect(await runAction(ctx, d, "remove")).toEqual({ ok: true, entry: null, message: '{"command":"q"}' });
    expect(json(host, STASH)).toEqual({});
  });
});
