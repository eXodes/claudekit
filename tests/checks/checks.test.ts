import { describe, expect, it } from "vitest";
import { runChecks } from "../../src/lib/checks";
import { hookMissingScript } from "../../src/lib/checks/hook-missing-script";
import { mcpDuplicate } from "../../src/lib/checks/mcp-duplicate";
import { pluginUnused } from "../../src/lib/checks/plugin-unused";
import { settingShadowed } from "../../src/lib/checks/setting-shadowed";
import { unknownSetting } from "../../src/lib/checks/unknown-setting";
import { deprecatedSetting } from "../../src/lib/checks/deprecated-setting";
import { globalConfigSetting } from "../../src/lib/checks/global-config-setting";
import { invalidJson } from "../../src/lib/checks/invalid-json";
import type { Item } from "../../src/lib/scan/model";
import { createMemoryHost } from "../support/memory-host";

const item = (o: Partial<Item> & Pick<Item, "id" | "kind" | "name">): Item => ({ layer: "global", file: "/f", value: null, readonly: false, ...o });
const hook = (id: string, command: string, o: Partial<Item> = {}) =>
  item({ id, kind: "hook", name: "PreToolUse", value: { matcher: "Bash", hooks: [{ type: "command", command }] }, ...o });
const host = createMemoryHost({ "/sp ace/x.sh": "x", '/a "b"/x.sh': "x", "/Users/exo/bin/ok.sh": "x", "/proj/.claude/hooks/a.sh": "x", "/plug/scripts/p.sh": "x" });

describe("invalid-json", () => {
  it("flags json and frontmatter errors, not others", async () => {
    const f = await invalidJson.run([
      item({ id: "a", kind: "setting", name: "x", error: "invalid-json: bad" }),
      item({ id: "b", kind: "skill", name: "y", error: "invalid-frontmatter: bad" }),
      item({ id: "c", kind: "setting", name: "z", error: "read-failed: eacces" }),
      item({ id: "d", kind: "setting", name: "ok" }),
    ], host);
    expect(f.map((x) => [x.itemId, x.severity, x.message])).toEqual([["a", "error", "invalid-json: bad"], ["b", "error", "invalid-frontmatter: bad"]]);
  });
});

describe("hook-missing-script", () => {
  it("errors on missing absolute, ~ and var paths", async () => {
    const f = await hookMissingScript.run([
      hook("a", "/nope/x.sh --flag"),
      hook("b", "~/bin/gone.sh"),
      hook("c", "${CLAUDE_PROJECT_DIR}/.claude/hooks/missing.sh", { layer: "project-shared", project: "/proj" }),
      hook("d", "$CLAUDE_PROJECT_DIR/.claude/hooks/missing2.sh", { layer: "project-shared", project: "/proj" }),
      hook("e", "${CLAUDE_PLUGIN_ROOT}/scripts/gone.sh", { layer: "plugin", fromPlugin: "p@m", file: "/plug/hooks/hooks.json" }),
    ], host);
    expect(f.map((x) => x.itemId)).toEqual(["a", "b", "c", "d", "e"]);
    expect(f.every((x) => x.severity === "error")).toBe(true);
  });
  it("handles quoted paths", async () => {
    const f = await hookMissingScript.run([
      hook("a", '"/sp ace/x.sh" --flag'),
      hook("b", '"$CLAUDE_PROJECT_DIR"/.claude/hooks/a.sh', { layer: "project-shared", project: "/proj" }),
      hook("c", "'/sp ace/gone.sh'"),
    ], host);
    expect(f.map((x) => [x.itemId, x.message])).toEqual([["c", "Hook script not found: /sp ace/gone.sh"]]);
  });
  it("handles backslash escapes", async () => {
    const f = await hookMissingScript.run([
      hook("a", "/sp\\ ace/x.sh"),
      hook("b", '"/a \\"b\\"/x.sh" arg'),
      hook("c", "/sp\\ ace/gone.sh"),
    ], host);
    expect(f.map((x) => [x.itemId, x.message])).toEqual([["c", "Hook script not found: /sp ace/gone.sh"]]);
  });
  it("passes existing, bare, unresolvable and non-command handlers", async () => {
    const f = await hookMissingScript.run([
      hook("a", "~/bin/ok.sh"),
      hook("b", "node script.js"),
      hook("c", "${CLAUDE_PROJECT_DIR}/x.sh"),
      hook("d", "${CLAUDE_PROJECT_DIR}/.claude/hooks/a.sh", { layer: "project-shared", project: "/proj" }),
      hook("e", "${CLAUDE_PLUGIN_ROOT}/scripts/p.sh", { layer: "plugin", fromPlugin: "p@m", file: "/plug/hooks/hooks.json" }),
      hook("f", "./nope.sh"),
      item({ id: "g", kind: "hook", name: "Stop", value: { hooks: [{ type: "http", url: "/x" }] } }),
      item({ id: "h", kind: "hook", name: "Stop", value: "garbage" }),
    ], host);
    expect(f).toEqual([]);
  });
});

describe("mcp-duplicate", () => {
  it("warns on each item sharing a name across scopes", async () => {
    const f = await mcpDuplicate.run([
      item({ id: "g", kind: "mcp", name: "s", layer: "global" }),
      item({ id: "d", kind: "mcp", name: "s", layer: "desktop" }),
      item({ id: "p", kind: "mcp", name: "s", layer: "project-shared", project: "/proj" }),
      item({ id: "u", kind: "mcp", name: "unique", layer: "global" }),
    ], host);
    expect(f.map((x) => x.itemId).sort()).toEqual(["d", "g", "p"]);
    expect(f[0].severity).toBe("warning");
  });
  it("ignores same scope, plugin and managed", async () => {
    const f = await mcpDuplicate.run([
      item({ id: "a", kind: "mcp", name: "s", layer: "project-shared", project: "/a" }),
      item({ id: "b", kind: "mcp", name: "s", layer: "project-local", project: "/b" }),
      item({ id: "c", kind: "mcp", name: "s", layer: "plugin" }),
      item({ id: "d", kind: "mcp", name: "s", layer: "managed" }),
    ], host);
    expect(f).toEqual([]);
  });
});

describe("setting-shadowed", () => {
  it("info on the global item naming the project", async () => {
    const f = await settingShadowed.run([
      item({ id: "g", kind: "setting", name: "model", layer: "global" }),
      item({ id: "p", kind: "setting", name: "model", layer: "project-shared", project: "/proj" }),
    ], host);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ itemId: "g", severity: "info" });
    expect(f[0].message).toContain("/proj");
  });
  it("no finding without a global counterpart", async () => {
    const f = await settingShadowed.run([
      item({ id: "g", kind: "setting", name: "model", layer: "global" }),
      item({ id: "p", kind: "setting", name: "theme", layer: "project-local", project: "/proj" }),
    ], host);
    expect(f).toEqual([]);
  });
});

describe("plugin-unused", () => {
  it("flags disabled plugins only", async () => {
    const f = await pluginUnused.run([
      item({ id: "a", kind: "plugin", name: "a@m", value: false }),
      item({ id: "b", kind: "plugin", name: "b@m", value: true }),
    ], host);
    expect(f.map((x) => [x.itemId, x.severity])).toEqual([["a", "info"]]);
  });
});

describe("unknown-setting", () => {
  it("warns on unknown keys only", async () => {
    const f = await unknownSetting.run([
      item({ id: "a", kind: "setting", name: "bogusKey" }),
      item({ id: "b", kind: "setting", name: "model" }),
      item({ id: "c", kind: "setting", name: "diffTool" }),
      item({ id: "d", kind: "setting", name: "preferences", layer: "desktop" }),
      item({ id: "e", kind: "setting", name: "hasTrustDialogAccepted", layer: "project-local", file: "/Users/exo/.claude.json" }),
      item({ id: "f", kind: "setting", name: "maxEffortLevel" }),
      item({ id: "g", kind: "setting", name: "skipWebFetchPreflight" }),
    ], host);
    expect(f.map((x) => [x.itemId, x.severity])).toEqual([["a", "warning"]]);
  });
});

describe("global-config-setting", () => {
  it("notes global config keys set in a settings file only", async () => {
    const f = await globalConfigSetting.run([
      item({ id: "a", kind: "setting", name: "diffTool", file: "/Users/exo/.claude/settings.json" }),
      item({ id: "b", kind: "setting", name: "autoConnectIde", file: "/Users/exo/.claude.json" }),
      item({ id: "c", kind: "setting", name: "model", file: "/Users/exo/.claude/settings.json" }),
    ], host);
    expect(f.map((x) => [x.itemId, x.severity])).toEqual([["a", "info"]]);
  });
  it("copyOnSelect in a settings file is unknown", async () => {
    expect((await unknownSetting.run([item({ id: "a", kind: "setting", name: "copyOnSelect", file: "/Users/exo/.claude/settings.json" })], host)).map((x) => x.itemId)).toEqual(["a"]);
  });
});

describe("deprecated-setting", () => {
  it("notes deprecated keys from the schema", async () => {
    const f = await deprecatedSetting.run([
      item({ id: "a", kind: "setting", name: "includeCoAuthoredBy", value: false }),
      item({ id: "b", kind: "setting", name: "attribution" }),
      item({ id: "c", kind: "setting", name: "includeCoAuthoredBy", layer: "desktop" }),
    ], host);
    expect(f).toEqual([{ check: "deprecated-setting", severity: "info", itemId: "a", message: `"includeCoAuthoredBy" is deprecated. Use 'attribution' instead.` }]);
  });
});

describe("runChecks", () => {
  const bad = item({ id: "bad", kind: "setting", name: "settings.json", error: "invalid-json: Unexpected token" });
  it("one invalid-json finding; other checks skip errored items without throwing", async () => {
    const poisoned = [
      bad,
      item({ id: "h", kind: "hook", name: "Stop", value: { hooks: [{ type: "command", command: "/nope.sh" }] }, error: "invalid-json: x" }),
      item({ id: "m1", kind: "mcp", name: "s", layer: "global", error: "invalid-json: x" }),
      item({ id: "m2", kind: "mcp", name: "s", layer: "desktop" }),
      item({ id: "pl", kind: "plugin", name: "p", value: false, error: "read-failed: x" }),
    ];
    const f = await runChecks(poisoned, host, []);
    expect(f.filter((x) => x.itemId === "bad").map((x) => x.check)).toEqual(["invalid-json"]);
    expect(f.map((x) => x.check)).toEqual(["invalid-json", "invalid-json", "invalid-json"]);
  });
  it("a throwing host.stat loses nothing", async () => {
    const h = { ...host, stat: async (p: string) => { if (p === "/denied.sh") throw new Error("EACCES"); return null; } } as typeof host;
    const f = await runChecks([hook("h", "/denied.sh"), hook("m", "/gone.sh"), item({ id: "u", kind: "setting", name: "bogus" })], h, []);
    expect(f.map((x) => `${x.check}:${x.itemId}`)).toEqual(["hook-missing-script:m", "unknown-setting:u"]);
  });
  it("isolates a throwing check", async () => {
    const bomb = item({ id: "u", kind: "plugin", name: "p", value: false });
    Object.defineProperty(bomb, "error", { get() { throw new Error("boom"); } });
    const f = await runChecks([bomb], host, []);
    expect(f).toEqual([]);
  });
  it("disabled suppresses a check", async () => {
    const items = [item({ id: "a", kind: "mcp", name: "s", layer: "global" }), item({ id: "b", kind: "mcp", name: "s", layer: "desktop" })];
    expect((await runChecks(items, host, [])).map((x) => x.check)).toEqual(["mcp-duplicate", "mcp-duplicate"]);
    expect(await runChecks(items, host, ["mcp-duplicate"])).toEqual([]);
  });
  it("orders by check id then itemId", async () => {
    const items = [
      item({ id: "z", kind: "setting", name: "bogus1" }),
      item({ id: "a", kind: "setting", name: "bogus2" }),
      item({ id: "q", kind: "plugin", name: "p", value: false }),
      item({ id: "e", kind: "setting", name: "x", error: "invalid-json: y" }),
    ];
    expect((await runChecks(items, host, [])).map((x) => `${x.check}:${x.itemId}`)).toEqual(["invalid-json:e", "plugin-unused:q", "unknown-setting:a", "unknown-setting:z"]);
  });
});
