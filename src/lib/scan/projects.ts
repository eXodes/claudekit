import { expandHome, type Host } from "../platform/host";
import { paths } from "../platform/paths";
import { getAt, parseJson } from "../json/keypath";
import type { Layer } from "./tracked";

const trim = (p: string) => p.replace(/\/+$/, "") || "/";
export const isHome = (home: string, p: string) => trim(expandHome(home, p.trim())) === trim(home);

export async function suggestProjects(host: Host): Promise<{ path: string; exists: boolean }[]> {
  const text = await host.read(paths(host.home).claudeJson);
  const r = text === null ? null : parseJson(text);
  const projects = r?.ok ? getAt(r.value, ["projects"]) : undefined;
  if (typeof projects !== "object" || projects === null) return [];
  return Promise.all(Object.keys(projects).filter((p) => !isHome(host.home, p)).map(async (path) => ({ path, exists: (await host.stat(path)) !== null })));
}

const esc = (s: string) => s.replace(/[.+^${}()|[\]\\?]/g, "\\$&");
const GLOB: Record<string, string> = { "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" };
const globRe = (s: string) => new RegExp(`^${s.split(/(\*\*\/|\*\*|\*|\?)/).map((t) => GLOB[t] ?? esc(t)).join("")}$`);

function ignorer(text: string | null) {
  const rules = (text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("!"))
    .map((l) => {
      const dirOnly = l.endsWith("/");
      const s = dirOnly ? l.slice(0, -1) : l;
      const anchored = s.includes("/");
      const re = globRe(s.replace(/^\//, ""));
      return { dirOnly, anchored, re };
    });
  return (rel: string, isDir: boolean) =>
    rules.some((r) => (!r.dirOnly || isDir) && r.re.test(r.anchored ? rel : rel.slice(rel.lastIndexOf("/") + 1)));
}

const MEMORY: Record<string, Layer> = { "CLAUDE.md": "project-shared", "CLAUDE.local.md": "project-local" };

const walked = new WeakMap<Host, Map<string, { path: string; layer: Layer }[]>>();

// Gitignore applies to the walk only: settings.local.json and CLAUDE.local.md are normally gitignored but still config.
// lazy: with rescan false the last walk is reused, so a new nested CLAUDE.md shows up on the next refresh, not the next tick
export async function projectFiles(host: Host, root: string, rescan = true): Promise<{ path: string; layer: Layer }[]> {
  const cache = walked.get(host) ?? walked.set(host, new Map()).get(host)!;
  const hit = cache.get(root);
  if (!rescan && hit) return hit;
  const out = new Map<string, Layer>([
    [`${root}/.claude/settings.json`, "project-shared"],
    [`${root}/.claude/settings.local.json`, "project-local"],
    [`${root}/.mcp.json`, "project-shared"],
    [`${root}/.claude/CLAUDE.md`, "project-shared"],
    [`${root}/CLAUDE.md`, "project-shared"],
    [`${root}/CLAUDE.local.md`, "project-local"],
  ]);
  const ignored = ignorer(await host.read(`${root}/.gitignore`));
  const walk = async (dir: string, rel: string): Promise<void> => {
    for (const e of await host.list(dir)) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.name === "node_modules" || e.name === ".git" || ignored(r, e.isDir)) continue;
      if (e.isDir) await walk(`${dir}/${e.name}`, r);
      else if (e.name in MEMORY) out.set(`${dir}/${e.name}`, MEMORY[e.name]);
    }
  };
  await walk(root, "");
  const files = [...out].map(([path, layer]) => ({ path, layer }));
  cache.set(root, files);
  return files;
}
