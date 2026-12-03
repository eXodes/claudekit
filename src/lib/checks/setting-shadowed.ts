import { isProject, live, type Check, type Finding } from "./types";

export const settingShadowed: Check = {
  id: "setting-shadowed",
  async run(items) {
    const ok = live(items).filter((i) => i.kind === "setting");
    const projects = new Map<string, Set<string>>();
    for (const i of ok)
      if (isProject(i) && i.project) projects.set(i.name, (projects.get(i.name) ?? new Set()).add(i.project));
    const out: Finding[] = [];
    for (const i of ok) {
      const ps = i.layer === "global" ? projects.get(i.name) : undefined;
      if (ps) out.push({ check: "setting-shadowed", severity: "info", itemId: i.id, message: `"${i.name}" is also set in project ${[...ps].sort().join(", ")}` });
    }
    return out;
  },
};
