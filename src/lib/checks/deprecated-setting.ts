import { settingMeta } from "../schema/settings";
import { live, type Check } from "./types";

export const deprecatedSetting: Check = {
  id: "deprecated-setting",
  async run(items) {
    return live(items)
      .filter((i) => i.kind === "setting" && i.layer !== "desktop" && settingMeta(i.name)?.deprecated)
      .map((i) => ({
        check: "deprecated-setting",
        severity: "info" as const,
        itemId: i.id,
        message: `"${i.name}" is deprecated. ${settingMeta(i.name)?.description ?? ""}`.trim(),
      }));
  },
};
