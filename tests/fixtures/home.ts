const H = "/Users/exo";
const j = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const IP = `${H}/.claude/plugins/cache/acme/fmt/1.0.0`;
const M = "/Library/Application Support/ClaudeCode";
const D = `${H}/Library/Application Support/Claude`;
export const APP = `${H}/work/app`;
export const GONE = `${H}/work/gone`;

export function homeFiles(): Record<string, string> {
  return {
    [`${H}/.claude/settings.json`]: j({
      model: "sonnet",
      permissions: { allow: ["Bash(npm run *)"] },
      enabledPlugins: { "fmt@acme": true, "old@acme": false },
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "/x/block-rm.sh" }] }],
        Stop: [{ hooks: [{ type: "command", command: "say done" }] }],
      },
    }),
    [`${H}/.claude/settings.local.json`]: j({ theme: "dark" }),
    [`${H}/.claude/CLAUDE.md`]: "# Global rules\n",
    [`${H}/.claude/agents/reviewer.md`]: "---\nname: reviewer\ndescription: \"Reviews code: carefully\"\ntools: Read, Grep\nmodel: sonnet\n---\nYou review code.\n",
    [`${H}/.claude/skills/deploy/SKILL.md`]: "---\nname: deploy\ndescription: Deploy the app\nallowed-tools:\n  - Bash\n  - Read\n---\nSteps\n",
    [`${H}/.claude/commands/ship.md`]: "---\ndescription: Ship it\nargument-hint: [env]\n---\nShip $ARGUMENTS\n",
    [`${H}/.claude/plugins/installed_plugins.json`]: j({
      version: 2,
      plugins: { "fmt@acme": [{ scope: "user", installPath: IP, version: "1.0.0" }] },
    }),
    [`${IP}/skills/lint/SKILL.md`]: "---\nname: lint\ndescription: Lint\n---\nbody\n",
    [`${IP}/agents/fixer.md`]: "---\nname: fixer\ndescription: Fixes\n---\nbody\n",
    [`${IP}/commands/fmt.md`]: "Format everything\n",
    [`${IP}/hooks/hooks.json`]: j({ hooks: { PostToolUse: [{ matcher: "Edit|Write", hooks: [{ type: "command", command: "fmt" }] }] } }),
    [`${IP}/.mcp.json`]: j({ mcpServers: { "fmt-server": { command: "fmt-mcp" } } }),
    [`${H}/.claude.json`]: j({
      numStartups: 12,
      oauthAccount: { emailAddress: "secret@example.com" },
      theme: "dark",
      autoConnectIde: true,
      mcpServers: { "user-http": { type: "http", url: "https://example.com/mcp" } },
      projects: {
        [APP]: {
          mcpServers: { "local-stdio": { type: "stdio", command: "npx", args: ["-y", "x"] } },
          disabledMcpServers: ["user-http"],
          hasTrustDialogAccepted: true,
          lastCost: 1.2,
          lastSessionId: "abc",
        },
        [GONE]: { hasTrustDialogAccepted: true },
      },
    }),
    [`${M}/managed-settings.json`]: j({ availableModels: ["sonnet"] }),
    [`${M}/managed-settings.d/10-extra.json`]: j({ disableAllHooks: false }),
    [`${M}/managed-mcp.json`]: j({ mcpServers: { corp: { type: "http", url: "https://corp.example/mcp" } } }),
    [`${M}/CLAUDE.md`]: "Managed instructions\n",
    [`${D}/claude_desktop_config.json`]: j({
      mcpServers: { filesystem: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem"] } },
      preferences: { sidebarMode: "chat" },
    }),
    [`${D}/extensions-installations.json`]: j({ "ext-a": { version: "1.0.0" } }),
    [`${D}/Claude Extensions Settings/ext-a.json`]: j({ isEnabled: true, userConfig: {} }),
    [`${APP}/.claude/settings.json`]: j({ model: "opus", env: { FOO: "1" } }),
    [`${APP}/.claude/settings.local.json`]: j({ permissions: { deny: ["Read(./.env)"] } }),
    [`${APP}/.mcp.json`]: j({ mcpServers: { shared: { type: "http", url: "https://example.com/shared" } } }),
    [`${APP}/CLAUDE.md`]: "# App\n",
    [`${APP}/CLAUDE.local.md`]: "# Mine\n",
    [`${APP}/.claude/agents/planner.md`]: "---\nname: planner\ndescription: Plans\n---\nbody\n",
    [`${APP}/packages/web/CLAUDE.md`]: "# Web\n",
    [`${APP}/node_modules/x/CLAUDE.md`]: "# dep\n",
    [`${APP}/.git/CLAUDE.md`]: "# git\n",
    [`${APP}/ignored/CLAUDE.md`]: "# ignored\n",
    [`${APP}/big/CLAUDE.md`]: "x".repeat(300 * 1024),
    [`${APP}/bin/CLAUDE.md`]: "abc\0def",
    [`${APP}/.gitignore`]: "dist/\n*.log\n# comment\nignored/\n",
  };
}
