# ClaudeKit

See, edit, check and version every Claude Code and Claude Desktop config on your Mac, in one desktop app.

## Features

- **Home**: every config item in a layered tree (Desktop, Global, Managed, Plugins, each project) with an inspector that shows the source file, key, description and what overrides it.
- **Map**: a graph of how layers, projects, plugins and MCP servers connect.
- **Effective**: what each layer sets for a project and which value wins.
- **Timeline / time machine**: every change, including edits made outside the app, with diff, undo and restore to any point.
- **Ask Claude**: ask for reviews or edits in plain language; secrets are redacted before anything reaches Claude and every proposal is applied as a diff you approve.
- **Preferences**: forms for Claude Code settings (driven by the official settings schema), agent models, tracked projects and app options.
- **Local checks**: invalid JSON, missing hook scripts, duplicate MCP servers, shadowed, unknown and deprecated settings, unused plugins.
- **Actions**: enable, disable, add and remove plugins, skills, agents, commands and MCP servers, plus per-project MCP and claude.ai connector toggles.

## Install

1. Open the published ClaudeKit artifact in the Claude desktop app.
2. Choose **Install as app**.
3. Allow full access when asked. ClaudeKit needs it to read and write your config files.

macOS only for now. Windows is planned.

## What it reads and writes

| Path | Read | Write |
| --- | --- | --- |
| `~/.claude/` (settings, `CLAUDE.md`, agents, commands, skills, installed plugins) | yes | yes, except `settings.local.json` and `remote-settings.json` |
| `~/.claude.json` | listed key paths only: `mcpServers`, global config keys, and per tracked project `mcpServers`, `enabledMcpServers`, `disabledMcpServers`, `hasTrustDialogAccepted` | `mcpServers` through the `claude mcp` CLI; `projects[path].enabledMcpServers` / `disabledMcpServers` through the MCP toggle only |
| `<project>/.claude/` (settings, agents, commands, skills), `CLAUDE.md`, `CLAUDE.local.md` | yes | yes |
| `<project>/.mcp.json` | yes | through the `claude mcp` CLI |
| `~/Library/Application Support/Claude/` (`claude_desktop_config.json`, extensions) | `mcpServers` and extensions | `mcpServers` only; extensions are read-only |
| `/Library/Application Support/ClaudeCode/` (managed policy) | yes | never |

App data (history, preferences, disabled Desktop servers) lives in `~/Library/Application Support/ClaudeKit`.

## Safety model

- **One write path.** Every write to your files goes through `src/lib/write.ts`: re-read, check the value has not changed on disk, patch only the target key, write to a temp file and rename.
- **Trash only.** Removing a file moves it to the Trash. Nothing is deleted outright.
- **History and undo.** Every change, by you, Claude or another tool, is recorded with before and after content, so any change can be undone or restored.
- **Redaction before Claude.** Keys, tokens, env values and headers are replaced with a placeholder before anything is sent to Claude, and a proposal cannot set or reveal a secret.
- **No remote code.** The app is a single self-contained HTML file with no external scripts, styles or images.

## Development

```sh
npm ci
npm run check      # svelte-check, 0 errors and warnings
npx vitest run     # unit tests
npx vite build     # writes dist/index.html
npm run gen:schema # regenerate src/lib/schema/settings-meta.json from schema/
```

Layout of `src/lib`:

| Folder | What it holds |
| --- | --- |
| `scan/` | finding tracked files and building the item model |
| `checks/` | local checks |
| `history/` | history store, drift detection, diff, undo and restore |
| `claude/` | Ask Claude tools and redaction |
| `schema/` | settings metadata generated from the official schema |
| `views/` | pure view models for tree, graph, effective, timeline and preferences |
| `json/` | key-path get, set and format-preserving stringify |
| `platform/` | host abstraction over the desktop runtime, paths and the `claude` binary |

Top-level files in `src/lib` hold app state (`state.svelte.ts`), the safe write path (`write.ts`), actions (`actions.ts`) and preferences (`prefs.ts`). Pages are in `src/pages`, shared components in `src/components`.

## Publishing

Build, then publish `dist/index.html` as an artifact with the `desktop` and `sample` capabilities.

## Docs

- [Design specs](docs/superpowers/specs/): one file per feature, named `YYYY-MM-DD-<topic>-design.md`
- [Implementation plans](docs/superpowers/plans/): step-by-step build plans, named `YYYY-MM-DD-<topic>.md`
- [Claude config reference](docs/claude-config-reference.md)

## Known limitations

- Claude Code MCP servers can be toggled per project only through the `~/.claude.json` enabled and disabled arrays, and only for projects that already have an entry there (open the project in Claude Code once first).
- claude.ai connectors appear in a project only after they have been toggled once in `/mcp`.
- MCP servers provided by plugins are not listed in a project's MCP access.
- A running Claude Code session can overwrite changes ClaudeKit makes to `~/.claude.json`.
- A crash during a write may lose one history entry.
- The probe for the `claude` binary relies on a timeout backstop.
- A killed `claude` command is reported as a timeout.
