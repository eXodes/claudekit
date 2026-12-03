import type { Edge, Node } from "./graph";

const ROW: Record<Node["group"], number> = { layer: 0, project: 1, plugin: 2, mcp: 3 };

export function layout(g: { nodes: Node[]; edges: Edge[] }, width: number): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  for (const group of Object.keys(ROW) as Node["group"][]) {
    const row = g.nodes.filter((n) => n.group === group).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    row.forEach((n, i) => (out[n.id] = { x: ((i + 0.5) * width) / row.length, y: ROW[group] * 120 + 60 }));
  }
  return out;
}
