import type { Item, Kind } from "../scan/model";

export type Group = { label: string; items: Item[] };
export type Section = { key: string; label: string; note?: string; groups: Group[] };

const KINDS: [Kind, string][] = [
  ["setting", "Settings"],
  ["hook", "Hooks"],
  ["mcp", "MCP servers"],
  ["mcp-state", "MCP access"],
  ["plugin", "Plugins"],
  ["agent", "Agents"],
  ["skill", "Skills"],
  ["command", "Commands"],
  ["memory", "CLAUDE.md"],
  ["extension", "Extensions"],
];
const LAYERS = [["desktop", "Desktop"], ["global", "Global"], ["managed", "Managed"], ["plugin", "Plugins"]] as const;

export const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const parent = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

const byKind = (list: Item[]): Group[] =>
  KINDS.map(([k, label]) => ({ label, items: list.filter((i) => i.kind === k) })).filter((g) => g.items.length);

export function treeSections(items: Item[], projects: string[], missing: string[]): Section[] {
  const out: Section[] = [];
  for (const [layer, label] of LAYERS) {
    const list = items.filter((i) => i.layer === layer);
    if (list.length) out.push({ key: `layer:${layer}`, label, groups: byKind(list) });
  }
  const all = [...new Set([...projects, ...items.flatMap((i) => (i.project ? [i.project] : [])), ...missing])];
  const names = all.map(baseName);
  all.forEach((p, x) => {
    const clash = names.indexOf(names[x]) !== names.lastIndexOf(names[x]);
    out.push({
      key: `project:${p}`,
      label: clash ? `${names[x]} (${parent(p)})` : names[x],
      ...(missing.includes(p) ? { note: "Missing" } : {}),
      groups: byKind(items.filter((i) => i.project === p)),
    });
  });
  return out;
}
