import { expandHome } from "../platform/host";
import type { Item } from "../scan/model";
import { live, type Check, type Finding } from "./types";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const PROJECT_VAR = /\$\{CLAUDE_PROJECT_DIR\}|\$CLAUDE_PROJECT_DIR/;
const PLUGIN_VAR = /\$\{CLAUDE_PLUGIN_ROOT\}/;
const sub = (re: RegExp, s: string, v: string) => s.replace(new RegExp(re.source, "g"), () => v);

function pluginDir(i: Item): string | undefined {
  if (!i.fromPlugin) return undefined;
  const m = /^(.*)\/hooks\/hooks\.json$/.exec(i.file);
  return m?.[1];
}

function firstToken(cmd: string): string {
  let out = "", q = "";
  const t = cmd.trimStart();
  for (let k = 0; k < t.length; k++) {
    const ch = t[k];
    if (q === "'") ch === q ? (q = "") : (out += ch);
    else if (ch === "\\" && (!q || t[k + 1] === '"' || t[k + 1] === "\\") && k + 1 < t.length) out += t[++k];
    else if (q) ch === q ? (q = "") : (out += ch);
    else if (ch === '"' || ch === "'") q = ch;
    else if (/\s/.test(ch)) break;
    else out += ch;
  }
  return out;
}

// Resolved absolute path of the script token, or undefined when it is not a path or cannot be resolved.
function resolveScript(i: Item, home: string, command: string): string | undefined {
  const tok = firstToken(command);
  if (!tok) return undefined;
  if (!PROJECT_VAR.test(tok) && !PLUGIN_VAR.test(tok) && !/^(\/|~\/|\.\/)/.test(tok)) return undefined;
  const project = i.project;
  const plugin = pluginDir(i);
  let p = tok;
  if (PROJECT_VAR.test(p)) {
    if (!project) return undefined;
    p = sub(PROJECT_VAR, p, project);
  }
  if (PLUGIN_VAR.test(p)) {
    if (!plugin) return undefined;
    p = sub(PLUGIN_VAR, p, plugin);
  }
  if (p.startsWith("./")) return project ? `${project}/${p.slice(2)}` : plugin ? `${plugin}/${p.slice(2)}` : undefined;
  p = expandHome(home, p);
  return p.startsWith("/") ? p : undefined;
}

export const hookMissingScript: Check = {
  id: "hook-missing-script",
  async run(items, host) {
    const out: Finding[] = [];
    for (const i of live(items).filter((x) => x.kind === "hook")) {
      const handlers = isObj(i.value) && Array.isArray(i.value.hooks) ? i.value.hooks : [];
      for (const h of handlers) {
        if (!isObj(h) || h.type !== "command" || typeof h.command !== "string") continue;
        const path = resolveScript(i, host.home, h.command);
        if (path && !(await host.stat(path).catch(() => "unknown")))
          out.push({ check: "hook-missing-script", severity: "error", itemId: i.id, message: `Hook script not found: ${path}` });
      }
    }
    return out;
  },
};
