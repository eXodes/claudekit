import type { Host } from "../platform/host";
import type { Item } from "../scan/model";
import { deprecatedSetting } from "./deprecated-setting";
import { globalConfigSetting } from "./global-config-setting";
import { hookMissingScript } from "./hook-missing-script";
import { invalidJson } from "./invalid-json";
import { mcpDuplicate } from "./mcp-duplicate";
import { pluginUnused } from "./plugin-unused";
import { settingShadowed } from "./setting-shadowed";
import type { Check, Finding } from "./types";
import { unknownSetting } from "./unknown-setting";

export type { Check, Finding } from "./types";

export const CHECKS: Check[] = [invalidJson, hookMissingScript, mcpDuplicate, settingShadowed, pluginUnused, unknownSetting, deprecatedSetting, globalConfigSetting];

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export async function runChecks(items: Item[], host: Host, disabled: string[]): Promise<Finding[]> {
  const off = new Set(disabled);
  const all: Finding[] = [];
  for (const c of CHECKS) {
    if (off.has(c.id)) continue;
    try {
      all.push(...(await c.run(items, host)));
    } catch {
      // a failing check contributes nothing
    }
  }
  return all.sort((a, b) => cmp(a.check, b.check) || cmp(a.itemId, b.itemId));
}
