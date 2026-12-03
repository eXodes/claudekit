import { getAt } from "../json/keypath";
import type { Item } from "../scan/model";
import { effective, type Column, type Row } from "./effective";

export type Target = { layer: "global" } | { layer: "project-shared" | "project-local"; project: string };

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1) || p;
const RANK: Column[] = ["project-local", "project-shared", "global"];

export function layerFile(home: string, t: Target): string {
  if (t.layer === "global") return `${home}/.claude/settings.json`;
  return `${t.project}/.claude/settings${t.layer === "project-local" ? ".local" : ""}.json`;
}

export const targetLabel = (t: Target) => (t.layer === "global" ? "Global" : `${base(t.project)} (${t.layer === "project-local" ? "local" : "shared"})`);

export function targets(projects: string[]): { id: string; label: string; target: Target }[] {
  const all: Target[] = [
    { layer: "global" },
    ...projects.flatMap((project): Target[] => [
      { layer: "project-shared", project },
      { layer: "project-local", project },
    ]),
  ];
  return all.map((t) => ({ id: t.layer === "global" ? "global" : `${t.layer}:${t.project}`, label: targetLabel(t), target: t }));
}

// Labels of layers above the target that set this key, highest first.
// rows caches effective() per project; it is computed on demand when absent.
export function overriddenBy(items: Item[], t: Target, keyPath: string[], projects: string[], rows?: Map<string, Row[]>): string[] {
  const [key, ...rest] = keyPath;
  const sets = (v: unknown) => getAt(v, rest) !== undefined;
  const out: string[] = [];
  if (items.some((i) => i.layer === "managed" && i.kind === "setting" && i.name === key && sets(i.value))) out.push("managed policy");
  const above = RANK.slice(0, RANK.indexOf(t.layer));
  for (const p of t.layer === "global" ? projects : [t.project]) {
    const row = (rows?.get(p) ?? effective(items, p)).find((r) => r.key === `setting:${key}`);
    for (const col of above) {
      const cell = row?.cells[col];
      if (cell && sets(cell.value)) out.push(targetLabel({ layer: col as "project-local" | "project-shared", project: p }));
    }
  }
  return out;
}

const plain = /^[A-Za-z0-9][\w.\-\/\[\]]*$/;

export function setFrontmatterKey(text: string, key: string, value: string | undefined): string {
  const line = value === undefined ? null : `${key}: ${plain.test(value) ? value : JSON.stringify(value)}`;
  const lines = text.split("\n");
  const end = /^---\r?$/.test(lines[0] ?? "") ? lines.findIndex((l, i) => i > 0 && /^---\r?$/.test(l)) : -1;
  if (end < 0) return line === null ? text : `---\n${line}\n---\n${text}`;
  const re = new RegExp(`^${key}:`);
  const at = lines.findIndex((l, i) => i > 0 && i < end && re.test(l));
  if (at >= 0) {
    let stop = at + 1;
    while (stop < end && /^\s/.test(lines[stop])) stop++;
    lines.splice(at, stop - at, ...(line === null ? [] : [line]));
  } else if (line !== null) lines.splice(end, 0, line);
  return lines.join("\n");
}
