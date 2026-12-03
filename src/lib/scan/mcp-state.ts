import type { Item } from "./model";

export type Origin = "local" | "project" | "user" | "connector";
export type McpState = { origin: Origin; enabled: boolean };

const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const SETTINGS = /\/\.claude\/settings(\.local)?\.json$/;

// MCP servers that apply to each project, with the on/off state Claude Code reads from ~/.claude.json
// (enabledMcpServers/disabledMcpServers) or, for .mcp.json servers, from disabledMcpjsonServers.
// A name in both arrays counts as disabled.
export function mcpStateItems(items: Item[], projects: string[], claudeJson: string): Item[] {
  const live = items.filter((i) => !i.error);
  const servers = (f: (i: Item) => boolean) => live.filter((i) => i.kind === "mcp" && f(i)).map((i) => i.name);
  const user = servers((i) => i.layer === "global" && i.file === claudeJson);
  return projects.flatMap((p) => {
    const mine = (i: Item) => i.project === p;
    const list = (name: string, file: (f: string) => boolean) =>
      live.filter((i) => mine(i) && i.kind === "setting" && i.name === name && file(i.file)).flatMap((i) => names(i.value));
    const off = new Set(list("disabledMcpServers", (f) => f === claudeJson));
    const jsonOff = new Set(list("disabledMcpjsonServers", (f) => SETTINGS.test(f)));
    const rows = new Map<string, Origin>();
    const add = (ns: string[], o: Origin) => ns.forEach((n) => rows.has(n) || rows.set(n, o));
    add(servers((i) => mine(i) && i.file === claudeJson), "local");
    add(servers((i) => mine(i) && i.file === `${p}/.mcp.json`), "project");
    add(user, "user");
    add([...list("enabledMcpServers", (f) => f === claudeJson), ...off], "connector");
    return [...rows].map(([name, origin]): Item => {
      const enabled = !(origin === "project" ? jsonOff : off).has(name);
      const file = origin === "project" ? `${p}/.mcp.json` : claudeJson;
      return {
        id: `project-local:${p}:${file}#projects.${p}:mcp-state:${name}`,
        kind: "mcp-state", name, layer: "project-local", project: p, file,
        value: { origin, enabled } satisfies McpState, readonly: false, detail: origin, ...(enabled ? {} : { disabled: true }),
      };
    });
  });
}
