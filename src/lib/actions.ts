import { paths } from "./platform/paths";
import type { Host } from "./platform/host";
import { getAt, parseJson } from "./json/keypath";
import { detectDrift } from "./history/drift";
import type { Entry } from "./history/store";
import type { Item } from "./scan/model";
import type { Tracked } from "./scan/tracked";
import { withLock, writeJsonKey, type Ctx, type WriteResult } from "./write";

export type Action = "enable" | "disable" | "add" | "remove";
type Fail = Extract<WriteResult, { ok: false }>;
export type ActionResult = Fail | { ok: true; entry: Entry | null; message?: string };

const RESTART = "Restart Claude Desktop to apply";
const fail = (reason: Fail["reason"], message: string): Fail => ({ ok: false, reason, message });
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

const SCOPE = { global: "user", "project-shared": "project", "project-local": "local" } as const;
const scopeOf = (i: Item) => (i.layer in SCOPE ? SCOPE[i.layer as keyof typeof SCOPE] : undefined);
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dir = (p: string) => p.slice(0, p.lastIndexOf("/"));

type Route =
  | "plugin"
  | "file-skill"
  | "file-remove"
  | "mcp-project"
  | "mcp-cli"
  | "mcp-desktop"
  | "mcp-desktop-disabled";

function route(item: Item): Route | null {
  if (item.readonly || item.fromPlugin || item.error) return null;
  const scope = scopeOf(item);
  if (item.kind === "plugin") return scope && item.keyPath?.[item.keyPath.length - 2] === "enabledPlugins" ? "plugin" : null;
  if (item.kind === "skill" && scope) return base(item.file) === "SKILL.md" ? "file-skill" : null;
  if ((item.kind === "agent" || item.kind === "command") && scope) return "file-remove";
  if (item.kind !== "mcp") return null;
  if (item.layer === "desktop") return base(item.file) === "claude_desktop_config.json" && item.keyPath?.[0] === "mcpServers" ? (item.disabled ? "mcp-desktop-disabled" : "mcp-desktop") : null;
  if (item.layer === "project-shared") return item.project && item.file === `${item.project}/.mcp.json` ? "mcp-project" : null;
  return (item.layer === "global" || item.layer === "project-local") && base(item.file) === ".claude.json" ? "mcp-cli" : null;
}

export function availableActions(item: Item): Action[] {
  const r = route(item);
  switch (r) {
    case "plugin":
      return [item.value === true ? "disable" : "enable", "remove", "add"];
    case "file-skill":
      return ["enable", "disable", "remove"];
    case "file-remove":
      return ["remove"];
    case "mcp-project":
      return ["enable", "disable", "add", "remove"];
    case "mcp-cli":
      return ["add", "remove"];
    case "mcp-desktop":
      return ["disable", "add", "remove"];
    case "mcp-desktop-disabled":
      return ["enable", "remove"];
    default:
      return [];
  }
}

async function readJson(host: Host, path: string): Promise<{ ok: true; value: unknown } | Fail> {
  const text = await host.read(path);
  if (text === null) return { ok: true, value: {} };
  const r = parseJson(text);
  return r.ok ? r : fail("invalid", `Invalid JSON in ${path}: ${r.error}`);
}

async function patch(ctx: Ctx, file: string, keyPath: string[], next: unknown): Promise<WriteResult> {
  const r = await readJson(ctx.host, file);
  if (!r.ok) return r;
  return writeJsonKey(ctx, file, keyPath, next, getAt(r.value, keyPath), "editor");
}

async function cli(ctx: Ctx, cmd: string, cwd: string | undefined, tracked: Tracked[] | undefined): Promise<ActionResult> {
  let res;
  try {
    res = await ctx.host.exec(cmd, cwd);
  } catch (e) {
    return fail("io", msg(e));
  }
  if (res.code !== 0) return fail("io", res.stderr || res.stdout || `Command exited with ${res.code}: ${cmd}`);
  if (!tracked) return { ok: true, entry: null };
  try {
    return { ok: true, entry: await detectDrift(ctx.host, ctx.store, tracked, { source: "editor", note: cmd }) };
  } catch (e) {
    return fail("io", msg(e));
  }
}

const need = (input: Record<string, string> | undefined, key: string) => {
  const v = input?.[key]?.trim();
  return v ? v : null;
};

function mcpJson(input: Record<string, string> | undefined): { json: unknown } | Fail {
  const raw = need(input, "json");
  if (!raw) return fail("invalid", "input.json is required");
  const p = parseJson(raw);
  return p.ok && isObj(p.value) ? { json: p.value } : fail("invalid", "input.json must be a JSON object");
}

function settingsFile(item: Item, home: string): string | null {
  const root = item.project ? `${item.project}/.claude` : `${home}/.claude`;
  if (item.layer === "project-local") return `${root}/settings.local.json`;
  if (item.layer === "global" || item.layer === "project-shared") return `${root}/settings.json`;
  return null;
}

async function removeFile(ctx: Ctx, item: Item): Promise<ActionResult> {
  const target = item.kind === "skill" ? dir(item.file) : item.file;
  try {
    return await withLock(ctx, item.file, async () => {
      const text = await ctx.host.read(item.file);
      if (text === null) return fail("io", `${item.file} no longer exists`);
      const before = await ctx.store.put(text);
      await ctx.host.trash(target);
      const entry = await ctx.store.append({
        source: "editor",
        files: [{ path: item.file, before, after: null }],
        note: `removed ${target}`,
      });
      return { ok: true as const, entry };
    });
  } catch (e) {
    return fail("io", msg(e));
  }
}

async function mcpProject(ctx: Ctx, item: Item, action: Action, input: Record<string, string> | undefined, tracked: Tracked[] | undefined): Promise<ActionResult> {
  const project = item.project!;
  if (action === "add" || action === "remove") {
    if (action === "remove") return cli(ctx, `claude mcp remove ${shellQuote(item.name)} --scope project`, project, tracked);
    const name = need(input, "name");
    if (!name) return fail("invalid", "input.name is required");
    const j = mcpJson(input);
    if ("ok" in j) return j;
    return cli(ctx, `claude mcp add-json ${shellQuote(name)} ${shellQuote(JSON.stringify(j.json))} --scope project`, project, tracked);
  }
  const file = `${project}/.claude/settings.local.json`;
  const [on, off] = action === "enable" ? ["enabledMcpjsonServers", "disabledMcpjsonServers"] : ["disabledMcpjsonServers", "enabledMcpjsonServers"];
  const r = await readJson(ctx.host, file);
  if (!r.ok) return r;
  const list = (k: string) => {
    const v = getAt(r.value, [k]);
    return Array.isArray(v) ? v : undefined;
  };
  const [a, b] = [list(on), list(off)];
  let entry: Entry | null = null;
  // drop from the opposite list first so a partial failure never leaves the server in both
  for (const [key, cur, next] of [
    [off, b, b?.filter((n) => n !== item.name)],
    [on, a, a?.includes(item.name) ? a : [...(a ?? []), item.name]],
  ] as const) {
    if (!next || (cur && cur.length === next.length)) continue;
    const w = await writeJsonKey(ctx, file, [key], next, getAt(r.value, [key]), "editor");
    if (!w.ok) return w;
    entry = w.entry;
  }
  return { ok: true, entry };
}

async function mcpCli(ctx: Ctx, item: Item, action: Action, input: Record<string, string> | undefined, tracked: Tracked[] | undefined): Promise<ActionResult> {
  const scope = scopeOf(item)!;
  const cwd = item.project;
  if (action === "remove") return cli(ctx, `claude mcp remove ${shellQuote(item.name)} --scope ${scope}`, cwd, tracked);
  if (action !== "add") return fail("invalid", `${action} is not available for this server`);
  const name = need(input, "name");
  if (!name) return fail("invalid", "input.name is required");
  const j = mcpJson(input);
  if ("ok" in j) return j;
  return cli(ctx, `claude mcp add-json ${shellQuote(name)} ${shellQuote(JSON.stringify(j.json))} --scope ${scope}`, cwd, tracked);
}

const stashPath = (host: Host) => `${paths(host.home).appData}/desktop-mcp-disabled.json`;

async function readStash(host: Host): Promise<{ stash: Record<string, unknown> } | Fail> {
  const text = await host.read(stashPath(host));
  if (text === null) return { stash: {} };
  const p = parseJson(text);
  return p.ok && isObj(p.value) ? { stash: p.value } : fail("io", `${stashPath(host)} is not a JSON object`);
}

const writeStash = (host: Host, stash: Record<string, unknown>) => host.write(stashPath(host), JSON.stringify(stash, null, 2) + "\n");

export async function disabledDesktopServers(host: Host): Promise<Item[]> {
  const s = await readStash(host);
  if (!("stash" in s)) return [];
  const file = paths(host.home).desktopConfig;
  return Object.entries(s.stash).map(([name, value]) => ({
    id: `desktop::${file}#mcpServers.${name}:mcp:${name}:disabled`,
    kind: "mcp",
    name,
    layer: "desktop",
    file,
    keyPath: ["mcpServers", name],
    value,
    readonly: false,
    disabled: true,
  }));
}

async function mcpDesktop(ctx: Ctx, item: Item, action: Action, input: Record<string, string> | undefined): Promise<ActionResult> {
  const { host } = ctx;
  const file = item.file;
  const key = ["mcpServers", item.name];
  const done = (entry: Entry | null): ActionResult => ({ ok: true, entry, message: RESTART });
  try {
    return await withLock(ctx, stashPath(host), async (): Promise<ActionResult> => {
      if (action === "add") {
        const name = need(input, "name");
        if (!name) return fail("invalid", "input.name is required");
        const j = mcpJson(input);
        if ("ok" in j) return j;
        const w = await writeJsonKey(ctx, file, ["mcpServers", name], j.json, undefined, "editor");
        return w.ok ? done(w.entry) : w;
      }
      const s = await readStash(host);
      if (!("stash" in s)) return s;
      const stash = s.stash;
      if (item.disabled) {
        const entry = stash[item.name];
        if (entry === undefined) return fail("conflict", `${item.name} is no longer in the disabled list`);
        if (action === "enable") {
          const w = await writeJsonKey(ctx, file, key, entry, undefined, "editor");
          if (!w.ok) return w;
          delete stash[item.name];
          await writeStash(host, stash);
          return done(w.entry);
        }
        delete stash[item.name];
        await writeStash(host, stash);
        return done(null);
      }
      if (action === "disable") {
        const prev = stash[item.name];
        stash[item.name] = item.value;
        await writeStash(host, stash);
        const w = await writeJsonKey(ctx, file, key, undefined, item.value, "editor");
        if (!w.ok) {
          if (prev === undefined) delete stash[item.name];
          else stash[item.name] = prev;
          await writeStash(host, stash);
          return w;
        }
        return done(w.entry);
      }
      const w = await writeJsonKey(ctx, file, key, undefined, item.value, "editor");
      return w.ok ? done(w.entry) : w;
    });
  } catch (e) {
    return fail("io", msg(e));
  }
}

export async function runAction(
  ctx: Ctx,
  item: Item,
  action: Action,
  input?: Record<string, string>,
  tracked?: Tracked[],
): Promise<ActionResult> {
  if (!availableActions(item).includes(action)) return fail("invalid", `${action} is not available for ${item.kind} ${item.name}`);
  switch (route(item)) {
    case "plugin": {
      const scope = scopeOf(item)!;
      const cwd = item.project;
      let name = item.name;
      const verb = action === "add" ? "install" : action === "remove" ? "uninstall" : action;
      if (action === "add") {
        const n = need(input, "name");
        if (!n) return fail("invalid", "input.name is required");
        name = n;
      }
      const yes = action === "remove" ? " -y" : "";
      return cli(ctx, `claude plugin ${verb} ${shellQuote(name)} --scope ${scope}${yes}`, cwd, tracked);
    }
    case "file-skill": {
      if (action === "remove") return removeFile(ctx, item);
      const file = settingsFile(item, ctx.host.home);
      if (!file) return fail("invalid", "no settings file for this layer");
      return patch(ctx, file, ["skillOverrides", item.name], action === "enable" ? "on" : "off");
    }
    case "file-remove":
      return removeFile(ctx, item);
    case "mcp-project":
      return mcpProject(ctx, item, action, input, tracked);
    case "mcp-cli":
      return mcpCli(ctx, item, action, input, tracked);
    case "mcp-desktop":
    case "mcp-desktop-disabled":
      return mcpDesktop(ctx, item, action, input);
    default:
      return fail("invalid", "unsupported");
  }
}
