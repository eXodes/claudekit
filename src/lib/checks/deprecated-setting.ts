import { SETTINGS } from "../schema/settings";
import { live, type Check } from "./types";

export const deprecatedSetting: Check = {
  id: "deprecated-setting",
  async run(items) {
    return live(items)
      .filter((i) => i.kind === "setting" && i.layer !== "desktop" && SETTINGS[i.name]?.deprecated)
      .map((i) => ({
        check: "deprecated-setting",
        severity: "info" as const,
        itemId: i.id,
        message: `"${i.name}" is deprecated. ${SETTINGS[i.name].description ?? ""}`.trim(),
      }));
  },
};
