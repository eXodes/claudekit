import type { Host } from "../platform/host";
import { paths } from "../platform/paths";
import { projectFiles } from "./projects";

export type Layer = "desktop" | "global" | "project-shared" | "project-local" | "managed" | "plugin";
export type Tracked = { path: string; layer: Layer; project?: string; mode: "text" | "json"; keyPaths?: string[][] };

export const MAX_BYTES = 262144;
export const MANAGED_DIR = "/Library/Application Support/ClaudeCode";

export async function readText(host: Host, path: string, maxBytes = MAX_BYTES): Promise<string | null> {
  const st = await host.stat(path);
  if (!st || st.isDir || st.size > maxBytes) return null;
  const text = await host.read(path);
  return text === null || text.slice(0, 8192).includes("\0") ? null : text;
}

// agents/*.md, commands/*.md and skills/*/SKILL.md under a config base dir (~/.claude, <project>/.claude or a plugin root)
export async function extensionFiles(host: Host, base: string): Promise<string[]> {
  const out: string[] = [];
  for (const d of ["agents", "commands"])
    for (const e of await host.list(`${base}/${d}`)) if (e.isFile && e.name.endsWith(".md")) out.push(`${base}/${d}/${e.name}`);
  for (const e of await host.list(`${base}/skills`))
    if (e.isDir && (await host.stat(`${base}/skills/${e.name}/SKILL.md`))) out.push(`${base}/skills/${e.name}/SKILL.md`);
  return out;
}

const GLOBAL_CONFIG_KEYS = [
  "autoConnectIde", "autoInstallIdeExtension", "claudeInChromeDefaultEnabled", "copyFullResponse", "copyOnSelect",
  "defaultToAgentsView", "diffTool", "externalEditorContext", "leftArrowOpensAgents", "prStatusFooterEnabled", "theme", "verbose",
];
const PROJECT_KEYS = ["mcpServers", "disabledMcpServers", "enabledMcpServers", "hasTrustDialogAccepted"];

// Only user-facing config keys of ~/.claude.json are tracked; runtime state keys and the bare `projects` map are not.
export const claudeJsonKeyPaths = (projects: string[]): string[][] => [
  ["mcpServers"],
  ...GLOBAL_CONFIG_KEYS.map((k) => [k]),
  ...projects.flatMap((p) => PROJECT_KEYS.map((k) => ["projects", p, k])),
];

// Where tracked config can live, including files that are currently missing.
export function trackedScope(home: string, projects: string[], includeDesktop: boolean) {
  const p = paths(home);
  const roots = [p.claudeDir, MANAGED_DIR, ...projects, ...(includeDesktop ? [p.desktopConfig.slice(0, p.desktopConfig.lastIndexOf("/"))] : [])];
  return {
    tracks: (path: string) => path === p.claudeJson || roots.some((r) => path.startsWith(`${r}/`)),
    keyedUnits: (path: string): string[][] | undefined =>
      path === p.claudeJson ? claudeJsonKeyPaths(projects) : includeDesktop && path === p.desktopConfig ? [["mcpServers"]] : undefined,
  };
}

export async function listTracked(host: Host, projects: string[], includeDesktop: boolean, rescan = true): Promise<Tracked[]> {
  const p = paths(host.home);
  const out: Tracked[] = [];
  const add = async (path: string, layer: Layer, project?: string, keyPaths?: string[][]) => {
    if ((await readText(host, path, keyPaths ? Infinity : MAX_BYTES)) === null) return;
    out.push({ path, layer, ...(project ? { project } : {}), mode: path.endsWith(".json") ? "json" : "text", ...(keyPaths ? { keyPaths } : {}) });
  };
  const addDir = async (dir: string, layer: Layer) => {
    for (const e of await host.list(dir)) if (e.isFile && e.name.endsWith(".json")) await add(`${dir}/${e.name}`, layer);
  };

  for (const f of ["settings.json", "settings.local.json", "remote-settings.json", "CLAUDE.md"]) await add(`${p.claudeDir}/${f}`, "global");
  for (const f of await extensionFiles(host, p.claudeDir)) await add(f, "global");
  await add(p.claudeJson, "global", undefined, claudeJsonKeyPaths(projects));
  await add(`${p.claudeDir}/plugins/installed_plugins.json`, "plugin");

  for (const f of ["managed-settings.json", "managed-mcp.json", "CLAUDE.md"]) await add(`${MANAGED_DIR}/${f}`, "managed");
  await addDir(`${MANAGED_DIR}/managed-settings.d`, "managed");

  if (includeDesktop) {
    const dir = p.desktopConfig.slice(0, p.desktopConfig.lastIndexOf("/"));
    await add(p.desktopConfig, "desktop", undefined, [["mcpServers"]]);
    await add(`${dir}/extensions-installations.json`, "desktop");
    await addDir(`${dir}/Claude Extensions Settings`, "desktop");
  }

  for (const root of projects) {
    // keep a missing project visible downstream so buildModel can report it
    if (!(await host.stat(root))) {
      out.push({ path: `${root}/.claude/settings.json`, layer: "project-shared", project: root, mode: "json" });
      continue;
    }
    for (const f of await projectFiles(host, root, rescan)) await add(f.path, f.layer, root);
    for (const f of await extensionFiles(host, `${root}/.claude`)) await add(f, "project-shared", root);
  }
  return out;
}
