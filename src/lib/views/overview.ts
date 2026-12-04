import type { Finding } from "../checks/types";
import type { Item } from "../scan/model";

export type Severity = Finding["severity"];
export type OverviewRow = { itemId: string; name: string; file: string; message: string; severity: Severity; exists: boolean };
export type OverviewGroup = { check: string; severity: Severity; rows: OverviewRow[] };

const rank: Record<Severity, number> = { error: 3, warning: 2, info: 1 };

export function overview(findings: Finding[], items: Item[]): { errors: number; warnings: number; infos: number; groups: OverviewGroup[] } {
  const byId = new Map(items.map((i) => [i.id, i]));
  const byCheck = new Map<string, OverviewRow[]>();
  for (const f of findings) {
    const it = byId.get(f.itemId);
    const row: OverviewRow = { itemId: f.itemId, name: it?.name ?? "(removed item)", file: it?.file ?? "", message: f.message, severity: f.severity, exists: !!it };
    const rows = byCheck.get(f.check);
    if (rows) rows.push(row);
    else byCheck.set(f.check, [row]);
  }
  const groups = [...byCheck].map(([check, rows]): OverviewGroup => {
    rows.sort((a, b) => rank[b.severity] - rank[a.severity] || a.name.localeCompare(b.name));
    return { check, severity: rows[0].severity, rows };
  });
  groups.sort((a, b) => rank[b.severity] - rank[a.severity] || a.check.localeCompare(b.check));
  const count = (s: Severity) => findings.filter((f) => f.severity === s).length;
  return { errors: count("error"), warnings: count("warning"), infos: count("info"), groups };
}
