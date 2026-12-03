import type { Item, Kind } from "../scan/model";

export type Column = "desktop" | "global" | "project-shared" | "project-local";
export type Row = { key: string; kind: Kind; cells: Partial<Record<Column, { itemId: string; value: unknown }>>; winner?: Column; flags: ("duplicate" | "conflict")[] };

const KINDS = new Set<Kind>(["setting", "mcp", "hook", "plugin", "memory"]);
const CODE: Column[] = ["project-local", "project-shared", "global"];

const stable = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  ) ?? "undefined";

export function effective(items: Item[], project: string): Row[] {
  const rows = new Map<string, Row>();
  const managed = new Set<string>();
  for (const it of items) {
    if (!KINDS.has(it.kind)) continue;
    const key = `${it.kind}:${it.name}`;
    if (it.layer === "managed") { managed.add(key); continue; }
    if (it.layer === "plugin") continue;
    if ((it.layer === "project-shared" || it.layer === "project-local") && it.project !== project) continue;
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { key, kind: it.kind, cells: {}, flags: [] }));
    // several items can share a key within one layer (e.g. hooks with the same event); first one is shown
    r.cells[it.layer] ??= { itemId: it.id, value: it.value };
  }
  for (const r of rows.values()) {
    const cols = Object.keys(r.cells) as Column[];
    if (cols.length > 1) r.flags.push("duplicate");
    if (new Set(cols.map((c) => stable(r.cells[c]!.value))).size > 1) r.flags.push("conflict");
    r.winner = managed.has(r.key) ? undefined : CODE.find((c) => r.cells[c]) ?? (r.cells.desktop ? "desktop" : undefined);
  }
  return [...rows.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
