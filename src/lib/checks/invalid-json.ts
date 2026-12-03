import type { Check } from "./types";

export const invalidJson: Check = {
  id: "invalid-json",
  async run(items) {
    return items
      .filter((i) => i.error?.startsWith("invalid-json") || i.error?.startsWith("invalid-frontmatter"))
      .map((i) => ({ check: "invalid-json", severity: "error", itemId: i.id, message: i.error! }));
  },
};
