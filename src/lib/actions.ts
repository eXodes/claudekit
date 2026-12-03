import { paths } from "./platform/paths";
import type { ExecResult, Host } from "./platform/host";
import { CLAUDE_MISSING, claudeBin, forgetClaudeBin } from "./platform/claude-bin";
import { detectFormat, getAt, parseJson, setAt, stringify } from "./json/keypath";
import { sha256 } from "./history/hash";
import { detectDrift } from "./history/drift";
import type { Entry, FileChange } from "./history/store";
import type { Item } from "./scan/model";
import { NOT_OPENED, type McpState } from "./scan/mcp-state";
import { readText, type Tracked } from "./scan/tracked";
import { withLock, writeJsonKey, writeText, type Ctx, type WriteResult } from "./write";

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
  | "mcp-desktop-disabled"
  | "mcp-state";

function route(item: Item): Route | null {
  if (item.readonly || item.fromPlugin || item.error) return null;
  const scope = scopeOf(item);
  if (item.kind === "mcp-state") return item.project && isObj(item.value) ? "mcp-state" : null;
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
    case "mcp-state": {
      const v = item.value as McpState;
      return v.locked ? [] : [v.enabled ? "disable" : "enable"];
    }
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

const SETTINGS = { user: ".claude/settings.json", project: ".claude/settings.json", local: ".claude/settings.local.json" } as const;

const LAYER = { user: "global", project: "project-shared", local: "project-local" } as const;

// Files the command can write, including ones it may create, so unrelated pending edits are not relabeled as "editor".
function touched(ctx: Ctx, kind: "plugin" | "mcp", scope: "user" | "project" | "local", project: string | undefined): Tracked[] {
  const root = scope === "user" ? ctx.host.home : project;
  const p = paths(ctx.host.home);
  const at = (path: string, layer: Tracked["layer"]): Tracked => {
    const keyPaths = ctx.keyedUnits?.(path);
    return { path, layer, ...(scope !== "user" && project ? { project } : {}), mode: "json", ...(keyPaths ? { keyPaths } : {}) };
  };
  if (kind === "plugin") return [at(`${root}/${SETTINGS[scope]}`, LAYER[scope]), at(`${p.claudeDir}/plugins/installed_plugins.json`, "plugin")];
  return [scope === "project" ? at(`${root}/.mcp.json`, "project-shared") : at(p.claudeJson, "global")];
}

export const CLI_TIMEOUT_MS = 120_000;

// the desktop timeout should end the process; the race is a backstop so the app lock is never held forever
async function execCli(host: Host, cmd: string, cwd: string | undefined): Promise<ExecResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ExecResult>((r) => (timer = setTimeout(() => r({ stdout: "", stderr: "", code: null, timedOut: true }), CLI_TIMEOUT_MS + 5000)));
  try {
    return await Promise.race([host.exec(cmd, cwd, { timeout: CLI_TIMEOUT_MS }), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function cli(ctx: Ctx, args: string, cwd: string | undefined, tracked: Tracked[] | undefined, files: Tracked[]): Promise<ActionResult> {
  if (!tracked) return fail("invalid", "tracked files are required to record a CLI action");
  const cmd = `claude ${args}`;
  const bin = await claudeBin(ctx.host);
  if (!bin) return fail("io", CLAUDE_MISSING);
  const known = new Set(tracked.map((t) => t.path));
  const only = new Set(files.map((f) => f.path));
  const all = [...tracked, ...files.filter((f) => !known.has(f.path))];
  let res;
  try {
    // record pending outside edits first, or the command's entry would absorb other keys of a keyed file like ~/.claude.json
    await detectDrift(ctx.host, ctx.store, all, { scope: ctx });
    res = await execCli(ctx.host, `${shellQuote(bin)} ${args}`, cwd);
  } catch (e) {
    return fail("io", msg(e));
  }
  if (res.timedOut) return fail("io", "The claude command timed out");
  if (res.code === 127) {
    forgetClaudeBin(ctx.host);
    return fail("io", CLAUDE_MISSING);
  }
  if (res.code !== 0) return fail("io", res.stderr || res.stdout || `Command exited with ${res.code}: ${cmd}`);
  try {
    return { ok: true, entry: await detectDrift(ctx.host, ctx.store, all, { source: "editor", note: cmd, only: (p) => only.has(p), scope: ctx }) };
  } catch (e) {
    return fail("io", msg(e));
  }
}

const MCP_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;
const PLUGIN_ID = /^[A-Za-z0-9_][\w.-]*@[\w.-]+$/;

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

async function filesUnder(host: Host, d: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await host.list(d)) {
    if (e.isDir) out.push(...(await filesUnder(host, `${d}/${e.name}`)));
    else if (e.isFile) out.push(`${d}/${e.name}`);
  }
  return out;
}

// A skill is removed as a folder, so every text file in it is recorded and undo brings the whole skill back.
async function removeFile(ctx: Ctx, item: Item): Promise<ActionResult> {
  const target = item.kind === "skill" ? dir(item.file) : item.file;
  try {
    return await withLock(ctx, item.file, async () => {
      const text = await ctx.host.read(item.file);
      if (text === null) return fail("io", `${item.file} no longer exists`);
      const others = item.kind === "skill" ? (await filesUnder(ctx.host, target)).filter((p) => p !== item.file) : [];
      const files: FileChange[] = [{ path: item.file, before: await ctx.store.put(text), after: null }];
      const lost: string[] = [];
      for (const p of others) {
        const t = await readText(ctx.host, p);
        if (t === null) lost.push(p.slice(target.length + 1));
        else files.push({ path: p, before: await ctx.store.put(t), after: null });
      }
      await ctx.host.trash(target);
      const entry = await ctx.store.append({
        source: "editor",
        files,
        note: `removed ${target}${lost.length ? ` (not restorable: ${lost.join(", ")})` : ""}`,
      });
      return { ok: true as const, entry };
    });
  } catch (e) {
    return fail("io", msg(e));
  }
}

async function mcpProject(ctx: Ctx, item: Item, action: Action, input: Record<string, string> | undefined, tracked: Tracked[] | undefined): Promise<ActionResult> {
  const project = item.project!;
  const t = touched(ctx, "mcp", "project", project);
  if (action === "remove") return cli(ctx, `mcp remove --scope project -- ${shellQuote(item.name)}`, project, tracked, t);
  if (action === "add") return mcpAdd(ctx, "project", project, input, tracked, t);
  const file = `${project}/.claude/settings.local.json`;
  const [on, off] = action === "enable" ? ["enabledMcpjsonServers", "disabledMcpjsonServers"] : ["disabledMcpjsonServers", "enabledMcpjsonServers"];
  const text = await ctx.host.read(file);
  let root: unknown = {};
  if (text !== null) {
    const p = parseJson(text);
    if (!p.ok) return fail("invalid", `Invalid JSON in ${file}: ${p.error}`);
    root = p.value;
  }
  const list = (k: string) => {
    const v = getAt(root, [k]);
    return Array.isArray(v) ? v : [];
  };
  const [a, b] = [list(on), list(off)];
  const [na, nb] = [a.includes(item.name) ? a : [...a, item.name], b.filter((n) => n !== item.name)];
  if (na.length === a.length && nb.length === b.length) return { ok: true, entry: null };
  let next = setAt(root, [on], na);
  if (nb.length !== b.length) next = setAt(next, [off], nb);
  const w = await writeText(ctx, file, stringify(next, text === null ? { indent: "  ", trailingNewline: true } : detectFormat(text)), text === null ? null : await sha256(text), "editor");
  return w;
}

function mcpAdd(ctx: Ctx, scope: string, cwd: string | undefined, input: Record<string, string> | undefined, tracked: Tracked[] | undefined, files: Tracked[]): Promise<ActionResult> | ActionResult {
  const name = need(input, "name");
  if (!name || !MCP_NAME.test(name)) return fail("invalid", "input.name must match [A-Za-z0-9_-]+ and not start with -");
  const j = mcpJson(input);
  if ("ok" in j) return j;
  return cli(ctx, `mcp add-json --scope ${scope} -- ${shellQuote(name)} ${shellQuote(JSON.stringify(j.json))}`, cwd, tracked, files);
}

async function mcpCli(ctx: Ctx, item: Item, action: Action, input: Record<string, string> | undefined, tracked: Tracked[] | undefined): Promise<ActionResult> {
  const scope = scopeOf(item)!;
  const cwd = item.project;
  const t = touched(ctx, "mcp", scope, cwd);
  if (action === "remove") return cli(ctx, `mcp remove --scope ${scope} -- ${shellQuote(item.name)}`, cwd, tracked, t);
  if (action !== "add") return fail("invalid", `${action} is not available for this server`);
  return mcpAdd(ctx, scope, cwd, input, tracked, t);
}

// Per-project on/off for user, local and claude.ai connector servers, kept in ~/.claude.json (owner-confirmed route).
// Both arrays change in one history entry so undo restores them together.
async function mcpToggle(ctx: Ctx, project: string, name: string, action: Action): Promise<ActionResult> {
  const file = paths(ctx.host.home).claudeJson;
  const r = await readJson(ctx.host, file);
  if (!r.ok) return r;
  if (!isObj(getAt(r.value, ["projects", project]))) return fail("invalid", NOT_OPENED);
  const at = (k: string) => ["projects", project, k];
  const [on, off] = action === "enable" ? ["enabledMcpServers", "disabledMcpServers"] : ["disabledMcpServers", "enabledMcpServers"];
  const plan: [string, unknown[], unknown][] = [];
  for (const k of [on, off]) {
    const cur = getAt(r.value, at(k));
    if (cur !== undefined && !Array.isArray(cur)) return fail("invalid", `${at(k).join(".")} in ${file} is not a list`);
    const list = cur ?? [];
    if (k === on && !list.includes(name)) plan.push([k, [...list, name], cur]);
    if (k === off && list.includes(name)) plan.push([k, list.filter((n) => n !== name), cur]);
  }
  if (!plan.length) return { ok: true, entry: null };
  const files = [];
  for (const [k, next, base] of plan) {
    const w = await writeJsonKey(ctx, file, at(k), next, base, "editor", { record: false });
    if (!w.ok) {
      if (files.length) await ctx.store.append({ source: "editor", files, note: `${action} ${name} in ${project}` });
      return w;
    }
    files.push(w.change);
  }
  return { ok: true, entry: await ctx.store.append({ source: "editor", files, note: `${action} ${name} in ${project}` }) };
}

const stashPath = (host: Host) => `${paths(host.home).appData}/desktop-mcp-disabled.json`;

async function readStash(host: Host): Promise<{ stash: Record<string, unknown> } | Fail> {
  const text = await host.read(stashPath(host));
  if (text === null) return { stash: {} };
  const p = parseJson(text);
  return p.ok && isObj(p.value) ? { stash: p.value } : fail("io", `${stashPath(host)} is not a JSON object`);
}

async function writeStash(host: Host, stash: Record<string, unknown>) {
  const tmp = `${stashPath(host)}.tmp`;
  await host.write(tmp, JSON.stringify(stash, null, 2) + "\n");
  await host.rename(tmp, stashPath(host));
}

export async function disabledDesktopServers(host: Host): Promise<Item[]> {
  const s = await readStash(host);
  const file = paths(host.home).desktopConfig;
  if (!("stash" in s))
    return [{ id: `desktop::${stashPath(host)}:mcp:disabled-stash`, kind: "mcp", name: "desktop-mcp-disabled.json", layer: "desktop", file: stashPath(host), value: null, readonly: true, error: s.message }];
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
        return { ok: true, entry: null, message: JSON.stringify(entry) };
      }
      if (action === "disable") {
        if (item.name in stash) return fail("conflict", `${item.name} is already in the disabled list; remove or enable that one first`);
        stash[item.name] = item.value;
        await writeStash(host, stash);
        const w = await writeJsonKey(ctx, file, key, undefined, item.value, "editor");
        if (!w.ok) {
          delete stash[item.name];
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
      const verb = action === "add" ? "install" : action === "remove" ? "uninstall" : action;
      let name = item.name;
      if (action === "add") {
        const n = need(input, "name");
        if (!n || !PLUGIN_ID.test(n)) return fail("invalid", "input.name must be name@marketplace and not start with -");
        name = n;
      }
      const yes = action === "remove" ? " -y" : "";
      return cli(ctx, `plugin ${verb} --scope ${scope}${yes} -- ${shellQuote(name)}`, item.project, tracked, touched(ctx, "plugin", scope, item.project));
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
    case "mcp-state":
      return (item.value as McpState).origin === "project"
        ? mcpProject(ctx, { ...item, kind: "mcp" }, action, input, tracked)
        : mcpToggle(ctx, item.project!, item.name, action);
    default:
      return fail("invalid", "unsupported");
  }
}
