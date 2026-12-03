import { expect, test } from "vitest";
import { paths } from "../../src/lib/platform/paths";

test("paths for macOS home", () => {
  expect(paths("/Users/exo")).toEqual({
    appData: "/Users/exo/Library/Application Support/ClaudeKit",
    claudeDir: "/Users/exo/.claude",
    claudeJson: "/Users/exo/.claude.json",
    desktopConfig: "/Users/exo/Library/Application Support/Claude/claude_desktop_config.json",
  });
});
