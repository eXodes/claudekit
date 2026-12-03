import { KNOWN_KEYS } from "./known-keys";
import { live, type Check } from "./types";

// desktop and managed files carry keys outside the Claude Code settings index; ~/.claude.json is app state, not settings
export const unknownSetting: Check = {
  id: "unknown-setting",
  async run(items) {
    return live(items)
      .filter((i) => i.kind === "setting" && i.layer !== "desktop" && i.layer !== "managed" && !i.file.endsWith("/.claude.json") && !KNOWN_KEYS.has(i.name))
      .map((i) => ({ check: "unknown-setting", severity: "warning" as const, itemId: i.id, message: `Unknown setting "${i.name}"` }));
  },
};
