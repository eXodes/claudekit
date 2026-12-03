import { describe, expect, it } from "vitest";
import { claudeJsonKeyPaths, listTracked, trackedScope } from "../../src/lib/scan/tracked";
import { createMemoryHost } from "../support/memory-host";
import { APP, GONE, homeFiles } from "../fixtures/home";

const H = "/Users/exo";
const run = async (files = homeFiles(), projects = [APP], desktop = true) => {
  const host = createMemoryHost(files);
  return listTracked(host, projects, desktop);
};

describe("listTracked", () => {
  it("lists config files per layer", async () => {
    const t = await run();
    const by = (p: string) => t.find((x) => x.path === p);
    expect(by(`${H}/.claude/settings.json`)).toMatchObject({ layer: "global", mode: "json" });
    expect(by(`${H}/.claude/CLAUDE.md`)).toMatchObject({ layer: "global", mode: "text" });
    expect(by(`${H}/.claude/agents/reviewer.md`)?.layer).toBe("global");
    expect(by(`${H}/.claude/skills/deploy/SKILL.md`)?.layer).toBe("global");
    expect(by(`${H}/.claude/commands/ship.md`)?.layer).toBe("global");
    expect(by(`${H}/.claude/plugins/installed_plugins.json`)?.layer).toBe("plugin");
    expect(by("/Library/Application Support/ClaudeCode/managed-settings.json")?.layer).toBe("managed");
    expect(by("/Library/Application Support/ClaudeCode/managed-settings.d/10-extra.json")?.layer).toBe("managed");
    expect(by(`${H}/Library/Application Support/Claude/claude_desktop_config.json`)).toMatchObject({ layer: "desktop", keyPaths: [["mcpServers"]] });
    expect(by(`${APP}/.claude/settings.json`)).toMatchObject({ layer: "project-shared", project: APP });
    expect(by(`${APP}/.claude/settings.local.json`)?.layer).toBe("project-local");
    expect(by(`${APP}/.mcp.json`)?.layer).toBe("project-shared");
    expect(by(`${APP}/CLAUDE.local.md`)?.layer).toBe("project-local");
    expect(by(`${APP}/.claude/agents/planner.md`)?.layer).toBe("project-shared");
  });

  it("omits desktop files when includeDesktop is false", async () => {
    const t = await run(homeFiles(), [APP], false);
    expect(t.some((x) => x.layer === "desktop")).toBe(false);
  });

  it("gives ~/.claude.json read-whitelist key paths only", async () => {
    const t = (await run()).find((x) => x.path === `${H}/.claude.json`)!;
    const flat = t.keyPaths!.map((k) => k.join("."));
    expect(flat).toContain("mcpServers");
    expect(flat).toContain("theme");
    expect(flat).toContain(`projects.${APP}.mcpServers`);
    expect(flat).toContain(`projects.${APP}.hasTrustDialogAccepted`);
    expect(flat).not.toContain("projects");
    expect(flat.some((k) => /numStartups|oauthAccount|lastCost|lastSessionId/.test(k))).toBe(false);
    expect((await run()).filter((x) => x.keyPaths).map((x) => x.path).sort()).toEqual(
      [`${H}/.claude.json`, `${H}/Library/Application Support/Claude/claude_desktop_config.json`].sort(),
    );
  });

  it("finds nested CLAUDE.md but not node_modules, .git, gitignored, big or binary files", async () => {
    const p = (await run()).map((x) => x.path);
    expect(p).toContain(`${APP}/packages/web/CLAUDE.md`);
    expect(p).not.toContain(`${APP}/node_modules/x/CLAUDE.md`);
    expect(p).not.toContain(`${APP}/.git/CLAUDE.md`);
    expect(p).not.toContain(`${APP}/ignored/CLAUDE.md`);
    expect(p).not.toContain(`${APP}/big/CLAUDE.md`);
    expect(p).not.toContain(`${APP}/bin/CLAUDE.md`);
  });

  it("supports glob and plain-name gitignore entries", async () => {
    const files = { ...homeFiles(), [`${APP}/.gitignore`]: "*.log\ntmp\nsrc/gen*\n", [`${APP}/tmp/CLAUDE.md`]: "t", [`${APP}/src/gen1/CLAUDE.md`]: "g", [`${APP}/src/keep/CLAUDE.md`]: "k" };
    const p = (await run(files)).map((x) => x.path);
    expect(p).not.toContain(`${APP}/tmp/CLAUDE.md`);
    expect(p).not.toContain(`${APP}/src/gen1/CLAUDE.md`);
    expect(p).toContain(`${APP}/src/keep/CLAUDE.md`);
    expect(p).toContain(`${APP}/ignored/CLAUDE.md`);
  });

  it("keeps gitignored settings.local.json tracked", async () => {
    const files = { ...homeFiles(), [`${APP}/.gitignore`]: ".claude/settings.local.json\nCLAUDE.local.md\n" };
    const p = (await run(files)).map((x) => x.path);
    expect(p).toContain(`${APP}/.claude/settings.local.json`);
    expect(p).toContain(`${APP}/CLAUDE.local.md`);
  });

  it("does not throw for a missing project and still names it", async () => {
    const t = await run(homeFiles(), [APP, GONE]);
    expect(t.some((x) => x.project === GONE)).toBe(true);
  });

  it("returns nothing for an empty home", async () => {
    expect(await run({}, [], true)).toEqual([]);
  });
});

describe("trackedScope", () => {
  it("covers global, managed, project and (optionally) Desktop locations, and keys ~/.claude.json", () => {
    const s = trackedScope("/Users/exo", ["/work/app"], false);
    for (const p of ["/Users/exo/.claude.json", "/Users/exo/.claude/CLAUDE.md", "/work/app/CLAUDE.md", "/work/app/.claude/settings.json"]) expect(s.tracks(p), p).toBe(true);
    for (const p of ["/work/other/CLAUDE.md", "/work/app2/CLAUDE.md", "/Users/exo/Library/Application Support/Claude/claude_desktop_config.json"]) expect(s.tracks(p), p).toBe(false);
    expect(s.keyedUnits("/Users/exo/.claude.json")).toEqual(claudeJsonKeyPaths(["/work/app"]));
    expect(s.keyedUnits("/Users/exo/Library/Application Support/Claude/claude_desktop_config.json")).toBeUndefined();
    expect(trackedScope("/Users/exo", [], true).keyedUnits("/Users/exo/Library/Application Support/Claude/claude_desktop_config.json")).toEqual([["mcpServers"]]);
  });
});
