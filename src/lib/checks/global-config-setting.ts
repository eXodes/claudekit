import { isSettingsFile, settingMeta } from "../schema/settings";
import { live, type Check } from "./types";

// Global config keys are read from ~/.claude.json; in a settings file they do nothing.
export const globalConfigSetting: Check = {
  id: "global-config-setting",
  async run(items) {
    return live(items)
      .filter((i) => i.kind === "setting" && isSettingsFile(i.file) && settingMeta(i.name)?.globalConfig)
      .map((i) => ({
        check: "global-config-setting",
        severity: "info" as const,
        itemId: i.id,
        message: `"${i.name}" is read from ~/.claude.json, not settings files. Change it in Claude Code's /config.`,
      }));
  },
};
