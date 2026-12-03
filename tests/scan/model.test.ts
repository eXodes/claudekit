import { describe, expect, it } from "vitest";
import { buildModel, type Item } from "../../src/lib/scan/model";
import { listTracked } from "../../src/lib/scan/tracked";
import { createMemoryHost } from "../support/memory-host";
import { APP, GONE, homeFiles } from "../fixtures/home";

const H = "/Users/exo";
const D = `${H}/Library/Application Support/Claude`;
const scan = async (files = homeFiles(), projects = [APP]) => {
  const host = createMemoryHost(files);
  return buildModel(host, await listTracked(host, projects, true));
};
const find = (items: Item[], f: (i: Item) => boolean) => items.find(f);

describe("buildModel", () => {
  it("builds setting, hook and plugin items from user settings", async () => {
    const { items } = await scan();
    const model = find(items, (i) => i.kind === "setting" && i.name === "model" && i.layer === "global")!;
    expect(model).toMatchObject({ value: "sonnet", keyPath: ["model"], file: `${H}/.claude/settings.json`, readonly: false });
    expect(find(items, (i) => i.kind === "setting" && i.name === "permissions")?.value).toEqual({ allow: ["Bash(npm run *)"] });
    expect(find(items, (i) => i.kind === "setting" && i.name === "hooks")).toBeUndefined();
    expect(find(items, (i) => i.kind === "setting" && i.name === "enabledPlugins")).toBeUndefined();
    const hook = find(items, (i) => i.kind === "hook" && i.layer === "global" && i.name.startsWith("PreToolUse"))!;
    expect(hook.name).toBe("PreToolUse:Bash");
    expect(hook.keyPath).toEqual(["hooks", "PreToolUse", "0"]);
    expect(hook.value).toMatchObject({ matcher: "Bash" });
    expect(find(items, (i) => i.kind === "hook" && i.name === "Stop")).toBeDefined();
    const pl = find(items, (i) => i.kind === "plugin" && i.name === "old@acme")!;
    expect(pl).toMatchObject({ value: false, keyPath: ["enabledPlugins", "old@acme"], layer: "global" });
  });

  it("builds agent, skill, command and memory items with frontmatter", async () => {
    const { items } = await scan();
    const agent = find(items, (i) => i.kind === "agent" && i.layer === "global")!;
    expect(agent.name).toBe("reviewer");
    expect(agent.value).toMatchObject({ frontmatter: { name: "reviewer", description: "Reviews code: carefully", tools: "Read, Grep" }, body: "You review code.\n" });
    const skill = find(items, (i) => i.kind === "skill" && i.layer === "global")!;
    expect(skill.name).toBe("deploy");
    expect((skill.value as { frontmatter: Record<string, unknown> }).frontmatter["allowed-tools"]).toEqual(["Bash", "Read"]);
    expect(find(items, (i) => i.kind === "command" && i.layer === "global")).toMatchObject({ name: "ship" });
    expect(find(items, (i) => i.kind === "memory" && i.file === `${H}/.claude/CLAUDE.md`)?.value).toBe("# Global rules\n");
  });

  it("builds ~/.claude.json mcp items and config keys; never runtime keys", async () => {
    const { items } = await scan();
    expect(find(items, (i) => i.kind === "mcp" && i.name === "user-http")).toMatchObject({ layer: "global", keyPath: ["mcpServers", "user-http"], readonly: false });
    expect(find(items, (i) => i.kind === "mcp" && i.name === "local-stdio")).toMatchObject({ layer: "project-local", project: APP, keyPath: ["projects", APP, "mcpServers", "local-stdio"], readonly: false });
    expect(find(items, (i) => i.kind === "setting" && i.name === "autoConnectIde")).toMatchObject({ layer: "global", readonly: true, value: true });
    expect(find(items, (i) => i.name === "disabledMcpServers")).toMatchObject({ layer: "project-local", project: APP, readonly: true });
    expect(find(items, (i) => i.name === "hasTrustDialogAccepted" && i.project === APP)?.readonly).toBe(true);
    const names = items.map((i) => i.name);
    for (const n of ["numStartups", "oauthAccount", "lastCost", "lastSessionId", "projects"]) expect(names).not.toContain(n);
  });

  it("lists the MCP servers that apply to each project with their state", async () => {
    const files = homeFiles();
    const cj = JSON.parse(files[`${H}/.claude.json`]);
    cj.projects[APP].enabledMcpServers = ["claude.ai Gmail"];
    cj.projects[APP].disabledMcpServers = ["user-http", "claude.ai Drive", "local-stdio"];
    files[`${H}/.claude.json`] = JSON.stringify(cj);
    files[`${APP}/.claude/settings.local.json`] = JSON.stringify({ disabledMcpjsonServers: ["shared"] });
    files[`${H}/work/empty/README`] = "x";
    const { items } = await scan(files, [APP, `${H}/work/empty`, GONE]);
    const st = items.filter((i) => i.kind === "mcp-state");
    expect(st.filter((i) => i.project === APP).map((i) => [i.name, i.value])).toEqual([
      ["local-stdio", { origin: "local", enabled: false }],
      ["shared", { origin: "project", enabled: false }],
      ["user-http", { origin: "user", enabled: false }],
      ["claude.ai Gmail", { origin: "connector", enabled: true }],
      ["claude.ai Drive", { origin: "connector", enabled: false }],
    ]);
    expect(st.find((i) => i.name === "shared")?.file).toBe(`${APP}/.mcp.json`);
    expect(st.find((i) => i.name === "user-http")).toMatchObject({ file: `${H}/.claude.json`, layer: "project-local", disabled: true, readonly: false });
    expect(st.filter((i) => i.project === `${H}/work/empty`).map((i) => [i.name, i.value])).toEqual([["user-http", { origin: "user", enabled: true, locked: "Open this project in Claude Code once first" }]]);
    expect(st.some((i) => i.project === GONE)).toBe(false);
    expect(items.find((i) => i.name === "disabledMcpServers")?.readonly).toBe(true);
  });

  it("locks .mcp.json servers disabled in shared settings", async () => {
    const files = homeFiles();
    files[`${APP}/.mcp.json`] = JSON.stringify({ mcpServers: { shared: {}, other: {} } });
    files[`${APP}/.claude/settings.json`] = JSON.stringify({ disabledMcpjsonServers: ["shared"] });
    files[`${APP}/.claude/settings.local.json`] = JSON.stringify({ disabledMcpjsonServers: ["other"] });
    const st = (await scan(files)).items.filter((i) => i.kind === "mcp-state" && i.file === `${APP}/.mcp.json`);
    expect(st.map((i) => [i.name, i.value])).toEqual([
      ["shared", { origin: "project", enabled: false, locked: "Disabled in shared settings" }],
      ["other", { origin: "project", enabled: false }],
    ]);
  });

  it("marks managed items readonly", async () => {
    const { items } = await scan();
    const managed = items.filter((i) => i.layer === "managed");
    expect(managed.map((i) => i.name).sort()).toEqual(["CLAUDE.md", "availableModels", "corp", "disableAllHooks"].sort());
    expect(managed.every((i) => i.readonly)).toBe(true);
  });

  it("builds desktop mcp items and readonly extensions", async () => {
    const { items } = await scan();
    expect(find(items, (i) => i.layer === "desktop" && i.kind === "mcp")).toMatchObject({ name: "filesystem", readonly: false, keyPath: ["mcpServers", "filesystem"] });
    expect(items.some((i) => i.layer === "desktop" && i.name === "preferences")).toBe(false);
    const ext = items.filter((i) => i.kind === "extension");
    expect(ext).toHaveLength(1);
    expect(ext[0]).toMatchObject({ readonly: true, layer: "desktop", name: "ext-a", file: `${D}/extensions-installations.json`, detail: "1.0.0" });
    expect(ext[0].sources).toEqual([{ file: `${D}/Claude Extensions Settings/ext-a.json`, value: { isEnabled: true, userConfig: {} } }]);
  });

  it("merges each extension into one item labelled from its manifest", async () => {
    const id = "ant.dir.ant.anthropic.filesystem";
    const manifest = { name: "filesystem", display_name: "Filesystem", version: "2026.7.10", author: { name: "Anthropic" } };
    const files = {
      ...homeFiles(),
      [`${D}/extensions-installations.json`]: JSON.stringify({ extensions: { [id]: { id, version: "2026.7.10", manifest }, "ant.dir.x": { id: "ant.dir.x", manifest: { name: "x" } } } }),
      [`${D}/Claude Extensions Settings/${id}.json`]: JSON.stringify({ isEnabled: false, userConfig: { allowed_directories: ["/tmp"] } }),
      [`${D}/Claude Extensions Settings/orphan.json`]: JSON.stringify({ isEnabled: true }),
    };
    const ext = (await scan(files)).items.filter((i) => i.kind === "extension");
    expect(ext.map((i) => [i.name, i.detail ?? ""])).toEqual([["Filesystem", "2026.7.10 · Anthropic"], ["x", ""], ["ext-a", ""], ["orphan", ""]]);
    expect(ext[0].id).toContain(`:extension:${id}`);
    expect(ext[0].sources?.map((s) => s.value)).toEqual([{ isEnabled: false, userConfig: { allowed_directories: ["/tmp"] } }]);
    expect(ext[3]).toMatchObject({ file: `${D}/Claude Extensions Settings/orphan.json` });
    expect(ext[3].sources).toBeUndefined();
  });

  it("builds project items per layer", async () => {
    const { items } = await scan();
    const p = items.filter((i) => i.project === APP);
    expect(p.find((i) => i.name === "model")).toMatchObject({ layer: "project-shared", value: "opus" });
    expect(p.find((i) => i.name === "permissions")?.layer).toBe("project-local");
    expect(p.find((i) => i.kind === "mcp" && i.name === "shared")?.layer).toBe("project-shared");
    expect(p.find((i) => i.kind === "agent")).toMatchObject({ name: "planner", layer: "project-shared" });
    expect(p.find((i) => i.kind === "memory" && i.file === `${APP}/CLAUDE.local.md`)?.layer).toBe("project-local");
    expect(p.find((i) => i.kind === "memory" && i.file === `${APP}/packages/web/CLAUDE.md`)).toBeDefined();
    expect(p.some((i) => i.file.includes("node_modules"))).toBe(false);
  });

  it("builds readonly plugin-contributed items with fromPlugin", async () => {
    const { items } = await scan();
    const pl = items.filter((i) => i.layer === "plugin");
    expect(pl.map((i) => `${i.kind}:${i.name}`).sort()).toEqual(["agent:fixer", "command:fmt", "hook:PostToolUse:Edit|Write", "mcp:fmt-server", "skill:lint"].sort());
    expect(pl.every((i) => i.readonly && i.fromPlugin === "fmt@acme")).toBe(true);
  });

  it("has unique, stable ids", async () => {
    const a = (await scan()).items.map((i) => i.id);
    const b = (await scan()).items.map((i) => i.id);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length);
    const model = (await scan()).items.find((i) => i.name === "model" && i.layer === "global")!;
    expect(model.id).toBe(`global::${H}/.claude/settings.json#model:setting:model`);
  });

  it("invalid frontmatter yields an item with error", async () => {
    const files = { ...homeFiles(), [`${H}/.claude/agents/bad.md`]: "---\nname: bad\nthis is not yaml\n---\nbody\n", [`${H}/.claude/agents/open.md`]: "---\nname: open\nbody\n" };
    const { items } = await scan(files);
    for (const n of ["bad", "open"]) {
      const i = items.find((x) => x.kind === "agent" && x.name === n)!;
      expect(i.error).toMatch(/^invalid-frontmatter: /);
    }
    expect(items.find((x) => x.name === "reviewer")?.error).toBeUndefined();
  });

  it("Review Focus 3: broken settings.json becomes an error item; others still present", async () => {
    const files = { ...homeFiles(), [`${H}/.claude/settings.json`]: '{ "model": ' };
    const { items } = await scan(files);
    const bad = items.find((i) => i.file === `${H}/.claude/settings.json`)!;
    expect(bad).toMatchObject({ kind: "setting", name: "settings.json" });
    expect(bad.error).toMatch(/^invalid-json/);
    expect(items.filter((i) => i.file === `${H}/.claude/settings.json`)).toHaveLength(1);
    expect(items.some((i) => i.kind === "agent")).toBe(true);
    expect(items.some((i) => i.layer === "project-shared" && i.name === "model")).toBe(true);
  });

  it("Review Focus 5: a tracked project whose folder is gone is reported, not thrown", async () => {
    const { items, missingProjects } = await scan(homeFiles(), [APP, GONE]);
    expect(missingProjects).toEqual([GONE]);
    expect(items.some((i) => i.project === APP)).toBe(true);
    const host = createMemoryHost(homeFiles());
    const r = await buildModel(host, [{ path: `${GONE}/.claude/settings.json`, layer: "project-shared", project: GONE, mode: "json" }]);
    expect(r).toEqual({ items: [], missingProjects: [GONE] });
  });

  it("handles non-object JSON and an empty tracked list", async () => {
    const host = createMemoryHost({ [`${H}/.claude/settings.json`]: "[1]" });
    const r = await buildModel(host, [{ path: `${H}/.claude/settings.json`, layer: "global", mode: "json" }]);
    expect(r.items[0].error).toMatch(/^invalid-json/);
    expect(await buildModel(host, [])).toEqual({ items: [], missingProjects: [] });
  });
});

describe("invalid keyed files", () => {
  it("an unparsable keyed file is read-only, a plain one stays editable", async () => {
    const host = createMemoryHost({ ...homeFiles(), "/Users/exo/.claude.json": "{,", [`${APP}/.mcp.json`]: "{," });
    const r = await buildModel(host, await listTracked(host, [APP], true));
    const cj = r.items.find((i) => i.file === "/Users/exo/.claude.json");
    expect(cj?.error).toMatch(/^invalid-json/);
    expect(cj?.readonly).toBe(true);
    const mcp = r.items.find((i) => i.file === `${APP}/.mcp.json`);
    expect(mcp?.error).toMatch(/^invalid-json/);
    expect(mcp?.readonly).toBe(false);
  });
});
