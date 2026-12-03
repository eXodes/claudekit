import { parseJson } from "./json/keypath";
import type { Host } from "./platform/host";
import { isHome } from "./scan/projects";

export type Prefs = {
  claude: { modelTier: "quick" | "default" | "complex"; model?: string; effort?: "low" | "medium" | "high" };
  projects: string[];
  includeDesktop: boolean;
  disabledChecks: string[];
  driftMs: number;
  retention: { maxAgeDays?: number; maxEntries?: number };
  redactPatterns: string[];
};

export const DEFAULT_PREFS: Prefs = {
  claude: { modelTier: "default" },
  projects: [],
  includeDesktop: true,
  disabledChecks: [],
  driftMs: 10000,
  retention: {},
  redactPatterns: [],
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const strs = (v: unknown, fallback: string[]) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : [...fallback];
const validRe = (p: string) => {
  try {
    return !!new RegExp(p, "i");
  } catch {
    return false;
  }
};
const posInt = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined);
const oneOf = <T extends string>(v: unknown, set: readonly T[]) => set.find((x) => x === v);

const file = (appData: string) => `${appData}/prefs.json`;

export async function loadPrefs(host: Host, appData: string): Promise<Prefs> {
  const text = await host.read(file(appData));
  const parsed = text === null ? null : parseJson(text);
  if (!parsed?.ok || !isObj(parsed.value)) return structuredClone(DEFAULT_PREFS);
  const r = parsed.value;
  const c = isObj(r.claude) ? r.claude : {};
  const t = isObj(r.retention) ? r.retention : {};
  const model = typeof c.model === "string" ? c.model : undefined;
  const effort = oneOf(c.effort, ["low", "medium", "high"]);
  const maxAgeDays = posInt(t.maxAgeDays);
  const maxEntries = posInt(t.maxEntries);
  return {
    claude: {
      modelTier: oneOf(c.modelTier, ["quick", "default", "complex"]) ?? DEFAULT_PREFS.claude.modelTier,
      ...(model !== undefined && { model }),
      ...(effort && { effort }),
    },
    projects: strs(r.projects, DEFAULT_PREFS.projects).filter((p) => !isHome(host.home, p)),
    includeDesktop: typeof r.includeDesktop === "boolean" ? r.includeDesktop : DEFAULT_PREFS.includeDesktop,
    disabledChecks: strs(r.disabledChecks, DEFAULT_PREFS.disabledChecks),
    driftMs: typeof r.driftMs === "number" && Number.isInteger(r.driftMs) && r.driftMs >= 2000 ? r.driftMs : DEFAULT_PREFS.driftMs,
    retention: { ...(maxAgeDays && { maxAgeDays }), ...(maxEntries && { maxEntries }) },
    redactPatterns: strs(r.redactPatterns, DEFAULT_PREFS.redactPatterns).filter(validRe),
  };
}

export async function savePrefs(host: Host, appData: string, p: Prefs): Promise<void> {
  const path = file(appData);
  const tmp = `${path}.tmp`;
  await host.write(tmp, JSON.stringify(p, null, 2) + "\n");
  await host.rename(tmp, path);
}
