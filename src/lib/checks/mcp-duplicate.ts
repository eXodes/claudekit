import { isProject, live, type Check, type Finding } from "./types";

const scope = (layer: string, project: boolean) => (project ? "project" : layer);

export const mcpDuplicate: Check = {
  id: "mcp-duplicate",
  async run(items) {
    const byName = new Map<string, typeof items>();
    for (const i of live(items))
      if (i.kind === "mcp" && (i.layer === "desktop" || i.layer === "global" || isProject(i)))
        byName.set(i.name, [...(byName.get(i.name) ?? []), i]);
    const out: Finding[] = [];
    for (const [name, group] of byName) {
      const scopes = new Set(group.map((i) => scope(i.layer, isProject(i))));
      if (scopes.size < 2) continue;
      const list = [...scopes].sort().join(", ");
      for (const i of group)
        out.push({ check: "mcp-duplicate", severity: "warning", itemId: i.id, message: `MCP server "${name}" is defined in multiple scopes (${list})` });
    }
    return out;
  },
};
