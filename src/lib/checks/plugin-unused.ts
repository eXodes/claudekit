import { live, type Check } from "./types";

export const pluginUnused: Check = {
  id: "plugin-unused",
  async run(items) {
    return live(items)
      .filter((i) => i.kind === "plugin" && i.value === false)
      .map((i) => ({ check: "plugin-unused", severity: "info" as const, itemId: i.id, message: `Plugin ${i.name} is installed but disabled` }));
  },
};
