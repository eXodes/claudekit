import type { Item } from "../scan/model";

export type Node = { id: string; label: string; group: "layer" | "project" | "plugin" | "mcp" };
export type Edge = { from: string; to: string; kind: "provides" | "overrides" | "duplicates" };

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1) || p;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function graph(items: Item[], filter: { project?: string }): { nodes: Node[]; edges: Edge[] } {
  const nodes = new Map<string, Node>();
  const edges = new Map<string, Edge>();
  const node = (n: Node) => { nodes.set(n.id, n); return n.id; };
  const edge = (from: string, to: string, kind: Edge["kind"]) => edges.set(`${from}>${to}:${kind}`, { from, to, kind });
  const owners = new Map<string, Set<string>>();
  const globalKeys = new Set<string>();
  const projectKeys = new Map<string, Set<string>>();

  for (const it of items) {
    if (it.layer === "managed") continue;
    const isProj = it.layer === "project-shared" || it.layer === "project-local";
    if (isProj && filter.project && it.project !== filter.project) continue;
    let owner: string;
    if (isProj && it.project) owner = node({ id: `project:${it.project}`, label: base(it.project), group: "project" });
    else if (it.layer === "plugin" && it.fromPlugin) {
      owner = node({ id: `plugin:${it.fromPlugin}`, label: it.fromPlugin, group: "plugin" });
      edge(owner, node({ id: "layer:global", label: "Global", group: "layer" }), "provides");
    } else if (it.layer === "desktop") owner = node({ id: "layer:desktop", label: "Desktop", group: "layer" });
    else owner = node({ id: "layer:global", label: "Global", group: "layer" });

    if (it.kind === "mcp") {
      const m = node({ id: `mcp:${it.name}`, label: it.name, group: "mcp" });
      edge(owner, m, "provides");
      (owners.get(it.name) ?? owners.set(it.name, new Set()).get(it.name)!).add(owner);
    } else if (it.kind === "setting") {
      if (it.layer === "global") globalKeys.add(it.name);
      else if (isProj && it.project) (projectKeys.get(owner) ?? projectKeys.set(owner, new Set()).get(owner)!).add(it.name);
    }
  }
  for (const [p, keys] of projectKeys)
    if (nodes.has("layer:global") && [...keys].some((k) => globalKeys.has(k))) edge(p, "layer:global", "overrides");
  for (const set of owners.values()) {
    const o = [...set].sort(cmp);
    for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) edge(o[i], o[j], "duplicates");
  }
  return {
    nodes: [...nodes.values()].sort((a, b) => cmp(a.id, b.id)),
    edges: [...edges.values()].sort((a, b) => cmp(`${a.from}>${a.to}:${a.kind}`, `${b.from}>${b.to}:${b.kind}`)),
  };
}
