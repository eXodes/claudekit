# Claude config reference (Claude Code + Claude Desktop, macOS)

Researched 2026-12-03 for ClaudeKit. Consumers: file scanner, precedence matrix, Preferences form, checks, plugin/MCP toggles (Tasks 7, 11, 12, 14, 16).

## 0. Conventions

- `VERIFIED` = stated on an official page (cited per section). `UNVERIFIED` = not on an official page; later tasks treat UNVERIFIED actions as read-only.
- Claude Code docs base: `https://code.claude.com/docs/en/<page>`. Desktop: `modelcontextprotocol.io`, `support.claude.com`, `claude.com/docs`.
- `~` = home dir. Project paths are relative to the project root. `CLAUDE_CONFIG_DIR`, if set, relocates `~/.claude` and `~/.claude.json` (claude-directory).
- Docs referenced Claude Code versions up to about v2.1.330. Several keys carry "Requires vX" notes; the app should tolerate unknown keys and missing keys.
- Not consulted: the schemastore `claude-code-settings.json` (egress proxy returned 403). Key list below comes from the official "All settings" page instead. The docs themselves say the schema "can lag behind the newest CLI releases".
- Settings files are strict JSON: no comments, no trailing commas (settings). A bad file is skipped whole (invalid JSON or schema-rejected value) or per entry (malformed rule, unknown hook event).

## 1. Claude Code file map (macOS)

Sources: settings, claude-directory, memory, mcp-quickstart, managed-settings, plugins/loading.

### 1.1 Settings and state files

| Path | Role | Written by | Track in app |
| --- | --- | --- | --- |
| `~/.claude/settings.json` | User settings | user, `/config`, `/model`, `claude plugin ...` | yes, whole file |
| `.claude/settings.json` | Shared project settings (commit) | user, `claude plugin install --scope project` | yes |
| `.claude/settings.local.json` | Project local, gitignored by Claude Code when it writes the file | user, permission prompts, `/skills` menu | yes |
| `~/.claude.json` | Claude Code's own state: account, per-project state, user/local MCP servers, global-config keys | Claude Code constantly | key paths only (section 9) |
| `~/.claude/backups/` | Earlier copies of `~/.claude.json`, newest 5 kept | Claude Code | no |
| `/Library/Application Support/ClaudeCode/managed-settings.json` | Managed policy | IT | read-only |
| `/Library/Application Support/ClaudeCode/managed-settings.d/*.json` | Managed drop-ins, merged with the above | IT | read-only |
| `/Library/Application Support/ClaudeCode/managed-mcp.json` | Managed MCP servers | IT | read-only |
| `/Library/Application Support/ClaudeCode/CLAUDE.md` | Managed instructions | IT | read-only |
| macOS MDM profile, domain `com.anthropic.claudecode` | Managed settings, same top-level keys | IT | read-only (not a file we parse) |
| `~/.claude/remote-settings.json` | Cached server-managed settings | Claude Code | read-only, optional |

Notes:
- A user-level `~/.claude/settings.local.json` is NOT documented (the local file exists only at project scope). The scanner reads it only if present, read-only, and never creates it. Not in the managed/user/project/local precedence stack.
- Installing Claude Code creates no settings file. `~/.claude/settings.json` is written when a user setting is saved.
- `settings.local.json` location in a git repo (v2.1.211+): at the repository root, not the start directory, except outside git, when the repo root is `~`, on Windows, or when ownership checks fail. Older versions left files in the start dir; both are read. Shared `.claude/settings.json` is read from the session's primary working directory only.
- Watched files hot-reload; most edits apply to a running session.

### 1.2 Instruction, extension and memory files

| Path | Kind | Notes |
| --- | --- | --- |
| `~/.claude/CLAUDE.md` | user instructions | loaded every session |
| `./CLAUDE.md` or `./.claude/CLAUDE.md` | project instructions | |
| `./CLAUDE.local.md` | local project instructions | create by hand, gitignore by hand |
| `CLAUDE.md`, `CLAUDE.local.md` in dirs above the working dir | loaded at launch | concatenated root-down |
| `CLAUDE.md` in subdirs below the working dir | loaded on demand when Claude touches a file there | |
| `AGENTS.md` (root, `.claude/`, any dir) | read only when no `CLAUDE.md`/`CLAUDE.local.md` exists in the working dir or above (default) | v2.1.277+ |
| `~/.claude/rules/*.md`, `.claude/rules/**/*.md` | rules; optional `paths:` frontmatter gates loading | |
| `~/.claude/agents/*.md`, `.claude/agents/*.md` | subagents | section 5 |
| `~/.claude/skills/<name>/SKILL.md`, `.claude/skills/<name>/SKILL.md` | skills | section 5; a dir with `.claude-plugin/plugin.json` under skills is a `@skills-dir` plugin |
| `~/.claude/commands/*.md`, `.claude/commands/*.md` | legacy single-file skills; skill wins on name clash | |
| `~/.claude/output-styles/*.md`, `.claude/output-styles/*.md` | output styles | |
| `~/.claude/workflows/*.js`, `.claude/workflows/*.js` | dynamic workflows | |
| `.mcp.json` | project MCP servers (commit) | section 7 |
| `~/.claude/plugins/` | plugin cache and install records | section 6.4 |
| `~/.claude/projects/<project>/memory/MEMORY.md` | auto memory | Claude-written; not config |
| `~/.claude/agent-memory/`, `.claude/agent-memory/` | subagent memory | Claude-written |
| `~/.claude/keybindings.json`, `~/.claude/themes/*.json` | UI customisation | |
| `~/.claude/history.jsonl`, `projects/*.jsonl`, `file-history/`, `stats-cache.json`, `debug/`, `plans/`, `tasks/`, `shell-snapshots/`, etc. | runtime data | never track |
| `~/.claude/.credentials.json` | login credentials | never read or store |

Load-order text (memory): "The table below lists them in load order, from broadest scope to most specific, so a project instruction appears in context after a user instruction." Order: managed, user, project, local.

`claudeMdExcludes` (settings) skips CLAUDE.md files by glob or absolute path.

## 2. Settings precedence (verbatim from settings)

"Settings precedence, highest first: managed settings, command line, project local, shared project, user. A key set at a higher level overrides the same key set lower down."

1. Managed settings (managed-settings.json, MDM, or server-managed). "Nothing in your own settings files or `--settings` overrides a managed key". A managed `model` is a starting default; the locks are `availableModels` and `deniedModels`.
2. Command line: JSON passed with `--settings` for that session only. Other flags (e.g. `--model`) are not part of this stack.
3. Project local: `.claude/settings.local.json`
4. Shared project: `.claude/settings.json`
5. User: `~/.claude/settings.json`

Rules for the matrix:
- Scalars: highest level that sets the key wins.
- Lists merge across files ("Claude Code combines the lists instead of picking one"), e.g. `permissions.allow`. Hooks merge across files; identical handlers run once (hooks).
- Exceptions to list merging, taken whole from the highest source: `fallbackModel`; `modelPicker` (only managed, `--settings`, user count; project/local ignored); `availableModels` (managed list is applied as-is); `modelSettings` resolves per model.
- Environment variables are NOT a level. Decided per key pair: `ANTHROPIC_MODEL` beats the `model` key from any file; `ANTHROPIC_DEFAULT_MODEL` applies only if no file sets `model`. `--model` beats `ANTHROPIC_MODEL`. `--effort` beats `effortLevel`; `CLAUDE_CODE_EFFORT_LEVEL` beats both. An `env` block in a file is an ordinary key.
- Keys that never apply from a repository file ("Scope" column of the settings index): `User, local, or managed`, `User or managed`, `User`, `Managed`, `Global config`. Also `permissions.defaultMode` values `auto` and `bypassPermissions` do not take effect from project or local files. Trust-gated until the folder is trusted: `permissions.allow`, `permissions.additionalDirectories`, `extraKnownMarketplaces`, most `env` values, `enabledMcpjsonServers`, `enableAllProjectMcpServers`. `deny` and `ask` apply immediately.
- Strict-value exceptions (a restrictive value from a lower level still wins over managed): `disableClaudeAiConnectors`, `enableArtifact` false, `isolatePeerMachines`, `permissions.blockReadsOutsideWorkingDirectories`, `permissions.blockWritesOutsideWorkingDirectories`, `permissions.denyInsteadOfPrompting`, `autoMode.classifyAllShell`, `remoteControlAtStartup` false, `crossSessionInbound`, `useAutoModeDuringPlan` false, `syncClaudeAiSkills` false, `syncClaudeAiPlugins` false, `maxEffortLevel` (lowest cap wins).
- Managed tier internal order (managed-settings): 1 remote/server-managed, 2 MDM plist or HKLM, 3 `managed-settings.d/*.json` + `managed-settings.json` merged, 4 HKCU (Windows). Default `managedSourcesBehavior` is `first-wins`.

`enabledPlugins` has its own six-source order (plugins/loading, lowest to highest): `--add-dir` dir files, user, project, local, `--settings` flag, managed. Merged key by key per plugin id; "the value that applies is the one from the highest-precedence source that mentions the id". Managed `true` force-enables, `false` blocks.

Model selection order (model-config), highest first: `/model` in session, `--model`, `ANTHROPIC_MODEL`, settings `model`, `ANTHROPIC_DEFAULT_MODEL`.
Effort resolution (model-config): `CLAUDE_CODE_EFFORT_LEVEL`, in-session pick, `--effort`, settings (`modelSettings[model].effortLevel`, else `effortLevel`), model default.

Source: https://code.claude.com/docs/en/settings, https://code.claude.com/docs/en/managed-settings, https://code.claude.com/docs/en/plugins/loading, https://code.claude.com/docs/en/model-config

## 3. Settings keys for the Preferences form

Source: https://code.claude.com/docs/en/settings-reference (All settings). "Scope" is from the docs: Any = user, project, local, managed.

### 3.1 Core keys (verified types and values)

| Key | Type | Allowed values | Default | Scope | Notes |
| --- | --- | --- | --- | --- | --- |
| `model` | string | alias or full model ID. Aliases: `default`, `best` (=opus), `fable`, `sonnet`, `opus`, `haiku`, `sonnet[1m]`, `opus[1m]`, `opusplan`, `opusplan[1m]`. Full IDs seen in docs: `claude-sonnet-5`, `claude-opus-5-5` | unset (account default) | Any | free-text with alias suggestions; do not hard-validate IDs |
| `effortLevel` | string | `low`, `medium`, `high`, `xhigh` (`max` NOT accepted here) | unset | Any | fallback for models without a saved level. Per-model: `modelSettings` |
| `modelSettings` | object | `{ "<model>": { "effortLevel": low\|medium\|high\|xhigh, "maxEffortLevel": low\|medium\|high\|xhigh\|max, "autoCompactWindow": int>=100000 or "auto" } }` | unset | Any | `/effort` saves here per model. `autoCompactWindow` needs v2.1.288+ |
| `maxEffortLevel` | string | `low`, `medium`, `high`, `xhigh`, `max` (`max` = no cap) | unset | Any | lowest cap across scopes applies |
| `permissions` | object | keys `allow`, `ask`, `deny` (string arrays), `additionalDirectories` (string array), `defaultMode`, `blockReadsOutsideWorkingDirectories`, `blockWritesOutsideWorkingDirectories`, `denyInsteadOfPrompting`, `disableBypassPermissionsMode`, `disableAutoMode` | unset | Any | rule syntax `Tool` or `Tool(content)`, e.g. `Bash(npm run *)`, `Read(./.env)` |
| `permissions.defaultMode` | string | `default`, `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`, `manual` (alias of `default`) | unset | Any | `auto` and `bypassPermissions` ignored from project/local files |
| `enabledPlugins` | object | `{ "<plugin>@<marketplace>": boolean }` | unset | Any | also `@inline`, `@skills-dir`, `@synced` origins (section 6) |
| `extraKnownMarketplaces` | object | `{ "<name>": { "source": {...}, "autoUpdate"?: boolean } }` | unset | Any | honoured from repo files only after trust. Source examples: `{"source":"github","repo":"owner/repo"}` |
| `env` | object | `{ "<VAR>": "<string>" }` | unset | Any | telemetry export vars ignored from project/local files |
| `hooks` | object | see section 4 | unset | Any | merges across files |
| `disableAllHooks` | boolean | true/false | unset (hooks run) | Any | also disables custom status line and `fileSuggestion` |
| `agent` | string | built-in or custom agent name | unset | Any | `--agent` overrides |
| `skillOverrides` | object | `{ "<skill>": "on" \| "name-only" \| "user-invocable-only" \| "off" }` | unset (all on) | Any | `/skills` menu writes to `.claude/settings.local.json`; plugin skills unaffected |
| `outputStyle` | string | built-in or custom style name | unset | Any | |
| `language` | string | any language name, not validated | unset | Any | |
| `alwaysThinkingEnabled` | boolean | `false` turns thinking off; `true` = no effect | unset (on) | Any | `MAX_THINKING_TOKENS` overrides |
| `fastMode` | boolean | | unset (off) | Any | |
| `availableModels` | string[] | aliases or IDs | unset (all) | Any | managed list is authoritative |
| `fallbackModel` | string[] | aliases or IDs, `"default"` expands | unset | Any | `--fallback-model` overrides |
| `theme` | string | `auto`, `dark`, `light`, `dark-daltonized`, `light-daltonized`, `dark-ansi`, `light-ansi`, `custom:<slug>`, `custom:<plugin>:<slug>` | `dark` | Any | older versions kept it in `~/.claude.json` |
| `editorMode` | string | `normal`, `vim` | `normal` | Any | |
| `viewMode` | string | `default`, `verbose`, `focus` | unset | Any | wins over `verbose` |
| `verbose` | boolean | | `false` | Any | |
| `tui` | string | `default`, `fullscreen` | unset (auto) | Any | |
| `cleanupPeriodDays` | integer | whole number >= 1 (`0` fails validation) | `30` | Any | |
| `autoUpdatesChannel` | string | `latest`, `stable` | unset (= `latest`) | Any | Homebrew ignores it |
| `autoMemoryEnabled` | boolean | | `true` | Any | |
| `claudeMdExcludes` | string[] | globs or absolute paths | unset | Any | |
| `enabledMcpjsonServers` | string[] | server names from `.mcp.json` | unset | Any | trust-gated in repo files |
| `disabledMcpjsonServers` | string[] | server names from `.mcp.json` | unset | Any | |
| `enableAllProjectMcpServers` | boolean | | unset (prompt) | Any | trust-gated in repo files |
| `allowedMcpServers` / `deniedMcpServers` | array of `{serverName}` or `{serverCommand: string[]}` or `{serverUrl}` (exactly one key per entry) | | unset | Any | lists merge across files |
| `disableClaudeAiConnectors` | boolean | | `false` | Any | `true` from any scope wins |
| `syncClaudeAiPlugins` / `syncClaudeAiSkills` | boolean | `false` stops sync and loading | unset (sync on) | User, local, managed | |
| `pluginConfigs` | object | `{ "<plugin-id>": { "options": {...}, "mcpServers"?: {...} } }` | unset | User or managed | answers to plugin config dialogs; may hold secrets, treat as sensitive |
| `attribution` | object or `false` | `{ "commit": string, "pr": string, "sessionUrl": boolean }`; `false` needs v2.1.281+ | standard text | Any | `includeCoAuthoredBy` is deprecated |
| `statusLine` | object | `{ "type": "command", "command": string, "padding"?: number, "refreshInterval"?: number>=1, "hideVimModeIndicator"?: boolean }` | unset | Any | |
| `plansDirectory` | string | path | unset | Any | |
| `preferredNotifChannel` | string | e.g. `terminal_bell` (full value list not captured) | unset | Any | UNVERIFIED value list |
| `spinnerTipsEnabled` | boolean | | on | Any | |
| `desktopSessionCleanupPeriodDays` | integer | days | unset | User or managed | |

### 3.2 Other keys that exist (index only; types not captured here)

Any file: `advisorModel`, `agentPushNotifEnabled`, `allowedHttpHookUrls`, `apiKeyHelper`, `autoCompactEnabled`, `autoCompactWindow`, `autoMemoryDirectory`, `autoScrollEnabled`, `awaySummaryEnabled`, `awsAuthRefresh`, `awsCredentialExport`, `bashOutputMaxChars`, `companyAnnouncements`, `crossSessionInbound`, `defaultShell`, `disableAgentView`, `disableBundledSkills`, `disableSkillShellExecution`, `disableWorkflows`, `enableWorkflows`, `emojiCompletionEnabled`, `enableArtifact`, `enforceAvailableModels`, `fastModePerSessionOptIn`, `fileCheckpointingEnabled`, `fileSuggestion`, `forceLoginMethod`, `forceLoginOrgUUID`, `gcpAuthRefresh`, `httpHookAllowedEnvVars`, `idleCompaction`, `includeGitInstructions`, `inputNeededNotifEnabled`, `isolatePeerMachines`, `maxProseWidth`, `minimumVersion`, `modelOverrides`, `otelHeadersHelper`, `prefersReducedMotion`, `promptCacheTtl`, `promptSuggestionEnabled`, `prUrlTemplate`, `remote.defaultEnvironmentId`, `remoteControlAtStartup`, `respectGitignore`, `respondToBashCommands`, `sandbox` (+ many `sandbox.*`), `showClearContextOnPlanAccept`, `showThinkingSummaries`, `showTurnDuration`, `skillListingBudgetFraction`, `skillListingMaxDescChars`, `spinnerTipsOverride`, `spinnerVerbs`, `subagentPromptCacheTtl`, `switchModelsOnFlag`, `syntaxHighlightingDisabled`, `teammateMode`, `terminalProgressBarEnabled`, `terminalTitleFromRename`, `timeFormat`, `timeZone`, `ultracode`, `voice`, `voiceEnabled`, `wheelScrollAccelerationEnabled`, `workflowKeywordTriggerEnabled`, `workflowSizeGuideline`, `worktree` (`baseRef`, `bgIsolation`, `sparsePaths`, `symlinkDirectories`).
User or managed only: `askUserQuestionTimeout`, `appendPlugins`, `prependPlugins`, `autoContinueAtUsageLimit`, `autoMode`, `axScreenReader`, `bashEditDiffEnabled`, `dialogExpiry`, `feedbackDrafts`, `footerLinksRegexes`, `forceLoginGatewayUrl`, `modelPicker`, `permissions.denyInsteadOfPrompting`, `processWrapper`, `skipAutoPermissionPrompt`, `spellcheck`, `sshConfigs`, `sshHostCommands`, `vimInsertModeRemaps`.
Managed only (show read-only): `allowAllClaudeAiMcps`, `allowClaudeInChromeWithManagedMcp`, `allowedChannelPlugins`, `allowedProviders`, `allowManagedHooksOnly`, `allowManagedMcpServersOnly`, `allowManagedPermissionRulesOnly`, `blockedMarketplaces`, `channelsEnabled`, `claudeMd`, `deniedModels`, `enforceAnthropicSignIn`, `managedMcpServers`, `managedSourcesBehavior`, `parentSettingsBehavior`, `policyHelper`, `requiredMinimumVersion`, `requiredMaximumVersion`, `strictKnownMarketplaces`, `strictPluginOnlyCustomization`, `disableCommandPluginSources`, `pluginTrustMessage`, `modelPricing`, and others in the index.
Deprecated or removed: `includeCoAuthoredBy` (use `attribution`), `disableArtifact` (use `enableArtifact`), `keybindingFlavor` (no effect), `taskOutputMaxChars` (removed v2.1.277).
Unknown keys: the form must preserve any key it does not model (round-trip unchanged).

### 3.3 Global-config keys (live in `~/.claude.json`, NOT settings files)

"Save these keys in `~/.claude.json`, not in a settings file. Claude Code ignores them anywhere else."

| Key | Type | Values | Default |
| --- | --- | --- | --- |
| `autoConnectIde` | boolean | | `false` |
| `autoInstallIdeExtension` | boolean | | `true` |
| `claudeInChromeDefaultEnabled` | boolean | | unset (off) |
| `copyFullResponse` | boolean | | `false` |
| `copyOnSelect` | boolean | | `true` |
| `defaultToAgentsView` | boolean | | `false` |
| `diffTool` | string | `auto`, `terminal` | `auto` |
| `externalEditorContext` | boolean | | `false` |
| `leftArrowOpensAgents` | boolean | | `true` |
| `prStatusFooterEnabled` | boolean | | `true` |
| `permissionExplainerEnabled` | boolean | removed v2.1.257, no effect | |
| `teammateDefaultModel` | string or null | removed v2.1.234, no effect | |

Read-only in v1: show these values but do not write them (they are config, but the only write path is a `~/.claude.json` key patch and that is outside the v1 write scope, section 9.1).

## 4. Hooks shape

Source: https://code.claude.com/docs/en/hooks, https://code.claude.com/docs/en/settings-reference (hooks)

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "if": "Bash(rm *)", "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/block-rm.sh", "args": [] }
        ]
      }
    ]
  }
}
```

Shape: `hooks` -> event name -> array of matcher groups `{ "matcher", "hooks": [handler] }`.

Events (34, from the hooks lifecycle table): `SessionStart`, `Setup`, `UserPromptSubmit`, `UserPromptExpansion`, `PreSkillShellCommand`, `PreToolUse`, `PermissionRequest`, `PermissionDenied`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Notification`, `MessageDisplay`, `SubagentStart`, `SubagentStop`, `TaskCreated`, `TaskCompleted`, `Stop`, `StopFailure`, `TeammateIdle`, `InstructionsLoaded`, `ConfigChange`, `CwdChanged`, `DirectoryAdded`, `FileChanged`, `WorktreeCreate`, `WorktreeRemove`, `PreCompact`, `PostCompact`, `PreModelSwitch`, `PostModelSwitch`, `Elicitation`, `ElicitationResult`, `SessionEnd`. An unknown event name yields a Settings Warning and the entry is skipped; the app must preserve unknown events.

Handler types: `command` (needs `command`; optional `args`, `async`, `asyncRewake`, `shell` bash|powershell, `onFailure` continue|block), `http` (`url`; `headers`, `allowedEnvVars`, `onFailure`), `mcp_tool` (`server`, `tool`; `input`, `onFailure`), `prompt` (`prompt`; `model`), `agent` (`prompt`; `model`; experimental). Common: `if` (permission-rule string, only on tool/permission events), `timeout` seconds (defaults 600 command/http/mcp_tool, 30 prompt, 60 agent), `statusMessage`, `once` (skill frontmatter only).

Matcher: `"*"`, `""` or omitted matches all; only `[A-Za-z0-9_- ,|]` = exact or `|`/`,` list; anything else = unanchored JS regex. MCP tools are `mcp__<server>__<tool>`; bare `mcp__server` matches nothing, use `mcp__server__.*`.

Hook locations: user, project, local settings; managed settings; plugin `hooks/hooks.json`; skill frontmatter; subagent frontmatter. Hooks from managed settings cannot be removed from other files. Plugin hooks are read-only in the inspector (spec).

## 5. Agent, skill, command frontmatter

### 5.1 Subagent (`agents/*.md`) - https://code.claude.com/docs/en/sub-agents

Markdown with YAML frontmatter; body is the system prompt. Only `name` and `description` required. Field names are camelCase; "unrecognized fields are silently ignored".

| Field | Req | Type / values |
| --- | --- | --- |
| `name` | yes | unique, <=256 chars, no `:` |
| `description` | yes | when to delegate |
| `tools` | no | comma string or YAML list; inherits all if omitted |
| `disallowedTools` | no | same format |
| `model` | no | `sonnet`, `opus`, `haiku`, `fable`, full model ID (e.g. `claude-opus-5-5`), or `inherit`; omitted = subagent model order |
| `permissionMode` | no | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan`, `manual` (alias of default); ignored for plugin subagents |
| `maxTurns` | no | integer |
| `autoCompactWindow` | no | int >= 100000 (v2.1.296+) |
| `skills` | no | skills to preload |
| `mcpServers` | no | server names or inline definitions; ignored for plugin subagents |
| `hooks` | no | scoped hooks; ignored for plugin subagents |
| `memory` | no | `user`, `project`, `local` |
| `background` | no | boolean |
| `omitClaudeMd` | no | boolean (v2.1.271+) |
| `effort` | no | `low`, `medium`, `high`, `xhigh`, `max` (model dependent) |
| `isolation` | no | `worktree` |
| `color` | no | `red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink`, `cyan` |
| `initialPrompt` | no | string (main-session agent only) |
| `experimental` | no | map; `cacheTtl`: `5m` or `1h` |

Priority when names clash (highest first): managed, `--agents` flag, `.claude/agents/`, `~/.claude/agents/`, plugin `agents/`.
Subagent model order: per-invocation `model` param, definition `model`, `CLAUDE_CODE_SUBAGENT_MODEL`, parent model.
Built-in subagents (no file): Explore, Plan, general-purpose, and a few others.

### 5.2 Skill (`skills/<name>/SKILL.md`) and command (`commands/*.md`) - https://code.claude.com/docs/en/skills

All fields optional; `description` recommended. Commands accept the same fields except `name` and `paths`. Booleans accept yes/no/on/off/1/0 and true/false.
Fields: `name`, `description`, `when_to_use`, `argument-hint`, `arguments`, `disable-model-invocation` (default false), `user-invocable` (default true), `allowed-tools`, `disallowed-tools`, `model` (`/model` values or `inherit`), `effort` (`low`, `medium`, `high`, `xhigh`, `max`), `context` (`fork`), `agent`, `background` (default true, with `context: fork`), `hooks`, `paths`, `shell` (`bash`, `powershell`), `metadata`, `license`, `compatibility`.
Skill locations: managed `.claude/skills/` dir, `~/.claude/skills/`, `.claude/skills/`, nested `<subdir>/.claude/skills/`, `--add-dir` dirs, plugin `<plugin>/skills/` (namespaced `/plugin:skill`), claude.ai account skills. Name clash priority: enterprise > personal > project. Skill beats a same-name command.

### 5.3 Other frontmatter (claude-directory)

`output-styles/*.md`: `name`, `description`, `keep-coding-instructions`, `force-for-plugin`. `rules/*.md`: `paths`.

## 6. Plugins

### 6.1 State model (plugins/loading)

Three stages: declared (settings) -> fetched (disk) -> loaded (session). After changes outside the `/plugin` panel run `/reload-plugins` or restart.

| State | Where | Notes |
| --- | --- | --- |
| Enabled/disabled | `enabledPlugins` in user/project/local settings (or `--settings`, managed) | the on/off source of truth |
| Marketplaces declared | `extraKnownMarketplaces` in settings; `claude plugin marketplace add` writes it to the chosen scope (default user) | |
| Marketplaces fetched | `~/.claude/plugins/known_marketplaces.json` (one per user: `source`, `installLocation`, `lastUpdated`, `autoUpdate`); clones in `~/.claude/plugins/marketplaces/<name>/` | claude.ai-hosted ones in `known_marketplaces_claudeai.json` |
| Installed plugins | `~/.claude/plugins/installed_plugins.json` (`scope`, `installPath`, `version`) | CLI-managed; do not hand-edit |
| Plugin files | `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` | old versions removed 14 days after update |
| Plugin data | `~/.claude/plugins/data/<plugin-id>/` | deleted on last-scope uninstall unless `--keep-data` |
| Synced from claude.ai | `~/.claude/plugins/synced/`, id `<name>@synced` | `.trash/` holds removed ones |

Plugin id forms: `<name>@<marketplace>`; session-only `<name>@inline` (`--plugin-dir`, `CLAUDE_CODE_PLUGIN_DIRS`); `<name>@skills-dir` (plugin folder under `~/.claude/skills/` or `.claude/skills/`); `<name>@synced`. Reserved marketplace names: `inline`, `skills-dir`, `synced`. Project `.claude/plugins/` is NOT scanned.

A plugin enabled only in project settings does not load until installed locally: `claude plugin install <name>@<marketplace> --scope project`.

### 6.2 Enable / disable

| Route | How | Supported? |
| --- | --- | --- |
| Settings key | set `"<name>@<marketplace>": true\|false` under `enabledPlugins` in the chosen scope file | documented key; manual route |
| CLI | `claude plugin enable <plugin> [--scope user\|project\|local]`, `claude plugin disable <plugin> [--scope ...]`, `claude plugin disable --all` | **preferred**: validates dependencies, org locks; scope auto-detected local, project, user |
| In session | `/plugin` panel; `/reload-plugins` | UI |

Behaviours the app must mirror: a higher-precedence scope can override (`Disabled in ~/.claude/settings.json but still loads`); to opt out of a project-enabled plugin set `false` in `.claude/settings.local.json`; enable fails if dependencies are missing; disable fails if another enabled plugin depends on it or the org requires it (synced); already-in-goal-state exits 1. Plugin-key writes for a scope not declaring the plugin: allowed only if the scope outranks the declaring one (writes an override).

### 6.3 Add / remove / update

| Action | CLI (preferred) | Settings route |
| --- | --- | --- |
| Install | `claude plugin install <plugin> [-s user\|project\|local] [--config k=v] [--json]` (alias `i`); default scope user | writes `enabledPlugins`; also fetches files and records `installed_plugins.json`. Setting the key alone does NOT install (declared, not fetched) except `extraKnownMarketplaces`-backed auto-fetch of enabled plugins at session start. Treat key-only as UNVERIFIED for "install" |
| Uninstall | `claude plugin uninstall <plugin> [-s scope] [--keep-data] [--prune] [-y]` (aliases `remove`, `rm`); default scope user | |
| Update | `claude plugin update <plugin> [-s user\|project\|local\|managed]` | |
| List | `claude plugin list [--json] [--available]` | |
| Marketplace add | `claude plugin marketplace add <source> [--scope user\|project\|local] [--sparse paths] [--json]` | adds entry to `extraKnownMarketplaces` |
| Marketplace list | `claude plugin marketplace list [--json]` | |
| Marketplace remove | `claude plugin marketplace remove <name> [--scope ...]` (alias `rm`). WARNING: removing from the last scope deletes the cache AND uninstalls every plugin from it | |
| Marketplace update | `claude plugin marketplace update <name>` | |
| Configure | `claude plugin configure <name>@<marketplace> [--values-stdin]` (v2.1.285+) | |

- `claude plugins` is an alias of `claude plugin`. Exit codes: 0 success, 1 failure.
- Install of marketplace plugins that run a command prompts `Run this command now? [y/N]`; `-y` is ignored inside a Claude Code session. The app should shell out only with explicit user confirmation.
- Marketplace `<source>` forms: `owner/repo[#ref|@ref]` (github), `user@host:path` (git ssh), `https://...git` (git), other https URL (marketplace.json), `./path` directory, `./file.json`.

**Supported route for the app:** enable/disable = CLI `claude plugin enable|disable` (or the documented `enabledPlugins` key patch as fallback, same effect for toggling); add/remove/install/uninstall = CLI only. Key-only install is UNVERIFIED, so the app should treat install/uninstall via direct file edits as read-only.

Source: https://code.claude.com/docs/en/plugins/cli-reference, https://code.claude.com/docs/en/plugins/loading, https://code.claude.com/docs/en/settings-reference (enabledPlugins, extraKnownMarketplaces)

### 6.4 Skills and plugin components

- Plugin skills are namespaced `/plugin:skill` and are NOT affected by `skillOverrides` ("manage those through `/plugin`").
- `claude plugin details <name>` prints a component inventory (skills, agents, hooks, MCP servers, LSP servers) for loaded plugins. `claude plugin list --json` includes `mcpServers`, `errors`, `notes`.

## 7. MCP servers

Source: https://code.claude.com/docs/en/mcp, https://code.claude.com/docs/en/mcp-quickstart

### 7.1 Scopes and storage

| Scope | Flag | File and key | Shared |
| --- | --- | --- | --- |
| local (default) | `--scope local` | `~/.claude.json` -> `projects["<abs path>"].mcpServers` | no |
| project | `--scope project` | `.mcp.json` -> `mcpServers` in project root | yes (commit) |
| user | `--scope user` | `~/.claude.json` -> top-level `mcpServers` | no |

Same-name precedence (whole entry from highest source, no field merge): `managedMcpServers` (v2.1.259+), local, project, user, plugin-provided, claude.ai connectors (connectors outrank plugins in `claude -p`, SDK and VS Code sessions). Local scope is keyed by repo root (or exact directory outside git). Claude Code does NOT read `~/.claude/.mcp.json`, `~/.claude/mcp.json` or `~/.claude/config/mcp.json`.

### 7.2 Entry formats

```json
{ "mcpServers": {
  "shared-http": { "type": "http", "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer ${API_KEY}" } },
  "local-stdio": { "type": "stdio", "command": "npx", "args": ["-y", "@playwright/mcp@latest"], "env": { "K": "${K}" } }
} }
```

`type` values: `http` (alias `streamable-http`), `sse` (deprecated), `stdio` (default when `command` present), `ws`, `sdk` (skipped in `.mcp.json`). An entry with `url` and no `type` is an error (read as stdio). Env expansion in `command`, `args`, `env`, `url`, `headers`: `${VAR}`, `${VAR:-default}`. Server names added via CLI: letters, numbers, hyphens, underscores only.
`.mcp.json` is read at session start; edits need a new session.

### 7.3 CLI

`claude mcp add [--transport http|sse|stdio] [--scope local|project|user] [--env K=V]... [--header "N: v"]... <name> <url>` or `<name> -- <command> [args...]`; `claude mcp add-json <name> '<json>' [--scope ...]` (or `-` for stdin, v2.1.327+); `claude mcp list`; `claude mcp get <name>`; `claude mcp remove <name> [--scope ...]` (errors `exists in multiple scopes` without `--scope`); `claude mcp login <name>`; `claude mcp logout <name>`; `claude mcp reset-project-choices`; `claude mcp add-from-claude-desktop` (macOS and WSL, interactive picker); `claude mcp serve`. There is no documented `claude mcp enable|disable` subcommand.

### 7.4 Enable / disable

| Server origin | Mechanism | Stored in |
| --- | --- | --- |
| user, local, plugin, managed, claude.ai connector, default-on built-in | `/mcp` panel toggle (keeps config) | `~/.claude.json` -> `projects[path].disabledMcpServers` (array of names; connectors under display name, e.g. `claude.ai Slack`) |
| default-off built-ins (e.g. `computer-use`) | `/mcp` toggle | `~/.claude.json` -> `projects[path].enabledMcpServers` |
| project `.mcp.json` servers | approval prompt, or settings keys | settings `enabledMcpjsonServers`, `disabledMcpjsonServers`, `enableAllProjectMcpServers`; reset with `claude mcp reset-project-choices` |

Claude Code consults only one of `disabledMcpServers` / `enabledMcpServers` per server; entries in the wrong list are ignored. The public docs describe these lists as storage only, but Exo (owner) confirmed that projects enable and disable MCP servers and claude.ai connectors through them, so a key-path patch is a **supported route (owner-confirmed)**. ClaudeKit keeps the two arrays consistent: disable adds the name to `disabledMcpServers` and removes it from `enabledMcpServers`, enable does the reverse, missing arrays are created and no other key is touched. It never creates a `projects[path]` entry: a project Claude Code has not opened yet is refused. A name in both arrays is shown as disabled. For `.mcp.json` servers the settings keys are documented and are the supported route.

### 7.5 Add / remove

Supported: `claude mcp add|add-json|remove`. Direct JSON edit of `.mcp.json` is documented ("Edit .mcp.json directly") and supported for project scope. Direct edit of `~/.claude.json` `mcpServers` / `projects[path].mcpServers` works (that is what the CLI writes) but the docs say you "don't need to edit these files directly"; treat as a key-path patch with the re-read-and-verify rule from spec section 6.

Source for managed servers: `managed-mcp.json` (path above), `managedMcpServers` setting (managed only), `allowedMcpServers` / `deniedMcpServers`. Read-only.

## 8. Skills, agents, commands: add / remove / enable / disable

| Item | Add / remove | Enable / disable | Supported route |
| --- | --- | --- | --- |
| Skill (user/project) | create or delete `skills/<name>/SKILL.md` folder (no CLI) | `skillOverrides` key (`on`, `name-only`, `user-invocable-only`, `off`) or frontmatter `disable-model-invocation` / `user-invocable`; deny rule `Skill(name)` in `permissions.deny` | files + `skillOverrides` key (documented) |
| Plugin skill | via plugin install | `/plugin` or plugin disable; `skillOverrides` does not apply | plugin CLI |
| Command | create or delete `commands/*.md` | frontmatter `disable-model-invocation` | files |
| Agent | create or delete `agents/*.md` | no off-switch documented. `agent` setting only chooses the main-thread agent | files |
| Output style | file in `output-styles/` | `outputStyle` key selects | key |

Inspector shows file bodies read-only (spec). Disabling "all skills": deny rule `Skill` (bare) in `permissions.deny`.

## 9. `~/.claude.json`: config vs runtime state

Official statement (settings, claude-directory): "Claude Code also keeps a fifth file, `~/.claude.json`, that it writes for itself; you don't need to edit it. It holds your account details, MCP server configurations, per-project state such as trust decisions, and the global config keys that `/config` writes for you." Table entry: "App state, account details, UI toggles, personal MCP servers." Loaded at session start; written back on `/config` changes and project trust. Corrupt file: copied to `~/.claude/backups/.claude.json.corrupted.<ts>`. Concurrent sessions rewrite it frequently (GitHub issue anthropics/claude-code#29036 on Windows describes it as mixed config plus per-tool-call runtime state).

### 9.1 Config keys: read scope vs write scope

Two separate questions per key path: "verified to exist" (safe to read and track) and "supported to write". Read scope is the whitelist below. Write scope is much narrower.

| Key path | Meaning | Verified to exist (read) | Supported to write |
| --- | --- | --- | --- |
| `mcpServers` (top level) | user-scope MCP servers | VERIFIED (mcp-quickstart) | yes, via `claude mcp add\|add-json\|remove --scope user` |
| `projects` (object keyed by absolute path) | project map used for discovery | VERIFIED (mcp, claude-directory `claude purge`) | no (read-only; never add or remove project entries) |
| `projects["<path>"].mcpServers` | local-scope MCP servers | VERIFIED (mcp) | yes, via `claude mcp add\|add-json\|remove --scope local` run in that project |
| `projects["<path>"].disabledMcpServers` | per-project disabled MCP list | VERIFIED (mcp) | yes, owner-confirmed: key-path patch from the project's enable/disable action only (section 7.4) |
| `projects["<path>"].enabledMcpServers` | per-project enabled MCP list (default-off built-ins, connectors) | VERIFIED (mcp) | yes, owner-confirmed: same action, kept consistent with `disabledMcpServers` |
| `projects["<path>"].hasTrustDialogAccepted` | per-project trust decision | VERIFIED (permissions, mcp) | NO, read-only (security-relevant) |
| `autoConnectIde`, `autoInstallIdeExtension`, `claudeInChromeDefaultEnabled`, `copyFullResponse`, `copyOnSelect`, `defaultToAgentsView`, `diffTool`, `externalEditorContext`, `leftArrowOpensAgents`, `prStatusFooterEnabled` | global-config keys, section 3.3 | VERIFIED (settings-reference) | NO in v1, read-only |
| `theme`, `verbose` (older versions) | legacy config; applies only when no settings file sets it | VERIFIED (settings-reference Scope lines) | NO; write `theme`/`verbose` in settings files instead |

Write scope summary: `mcpServers` and `projects[path].mcpServers`, through the `claude mcp` CLI, plus `projects[path].enabledMcpServers` / `disabledMcpServers` through a key-path patch from the enable/disable action (owner-confirmed). Nothing else in `~/.claude.json` is written by the app.

### 9.2 Runtime state / account / caches (never version, never display values)

Official only says the file holds "account details" and "per-project state such as trust decisions". Specific names below come from non-official sources (an Anthropic GitHub issue body and community gists) and are **UNVERIFIED**:

- Account: `oauthAccount` (accountUuid, emailAddress, organizationUuid), `userID`, `primaryApiKey`, `customApiKeyResponses` (may contain secrets). UNVERIFIED names; treat as sensitive.
- Counters and history: `numStartups`, `tipsHistory`, `memoryUsageCount`, `toolUsage`, `skillUsage`, `firstStartTime`, `lastReleaseNotesSeen`, `changelogLastFetched`, `subscriptionNoticeCount`. UNVERIFIED.
- Caches and flags: `cachedGrowthBookFeatures`, `cachedStatsigGates`, `cachedDynamicConfigs`, `clientDataCache`, `passesEligibilityCache`, `groveConfigCache`, `s1mAccessCache`, `feedbackSurveyState`. UNVERIFIED.
- Install/onboarding: `installMethod`, `autoUpdates`, `hasCompletedOnboarding`, `lastOnboardingVersion`, `migrationVersion`. UNVERIFIED.
- Per project runtime: `lastSessionId`, `lastCost`, `lastAPIDuration`, `lastDuration`, `lastTotalInputTokens`, `lastTotalOutputTokens`, `lastLinesAdded`, `lastLinesRemoved`, `exampleFiles`, `hasCompletedProjectOnboarding`, `projectOnboardingSeenCount`, `hasClaudeMdExternalIncludesApproved`, `activeWorktreeSession`. UNVERIFIED.
- Per project, ambiguous (config-like but legacy): `allowedTools`, `enabledMcpjsonServers`, `disabledMcpjsonServers`, `mcpContextUris`, `dontCrawlDirectory`. UNVERIFIED. The documented home for `enabledMcpjsonServers` / `disabledMcpjsonServers` is settings files (section 3.1); do not write them in `~/.claude.json`.

Recommendation for the app: the 9.1 table is the READ whitelist (what is tracked and shown). The WRITE scope is only `mcpServers` and `projects[path].mcpServers`, via the CLI. Everything else in the file is out of scope and untouched on write (patch-only writes, per spec).

## 10. Claude Desktop (macOS)

### 10.1 Files

| Path | Role | Source |
| --- | --- | --- |
| `~/Library/Application Support/Claude/claude_desktop_config.json` | main config; created by Settings > Developer > Edit Config | VERIFIED (modelcontextprotocol.io/docs/develop/connect-local-servers) |
| `~/Library/Logs/Claude/` (`mcp.log`, `mcp-server-<NAME>.log`) | logs | VERIFIED (same page) |
| `~/Library/Application Support/Claude/Claude Extensions/<id>/` | unpacked `.mcpb` extensions | UNVERIFIED (third-party site) |
| `~/Library/Application Support/Claude/extensions-installations.json` | registry of installed extensions | UNVERIFIED (third-party site) |
| `~/Library/Application Support/Claude/Claude Extensions Settings/<id>.json` | per-extension `{ "isEnabled": bool, "userConfig": {...} }` | UNVERIFIED (third-party site) |
| `/Library/Application Support/Claude/org-plugins/` | admin-provisioned org plugins | VERIFIED (claude.com/docs/third-party/claude-desktop/extensions); read-only |
| `/Library/Managed Preferences/com.anthropic.claudefordesktop.plist` | managed Desktop config (MDM) | VERIFIED (claude.com/docs/third-party/claude-desktop/configuration-format); read-only |

Windows (trivial): `%APPDATA%\Claude\claude_desktop_config.json`. Linux: `~/.config/Claude/claude_desktop_config.json`. `CLAUDE_USER_DATA_DIR` relocation is UNVERIFIED (gist).
The 3P variant (`Claude-3p`, `configLibrary/`) is a different deployment mode; out of scope.

### 10.2 `claude_desktop_config.json` keys

| Key | Type | Status |
| --- | --- | --- |
| `mcpServers` | object `{ "<name>": { "command": string (required), "args"?: string[], "env"?: {string:string} } }` | VERIFIED for `command`/`args`/`env` (MCP docs example). Remote `url`/`type: http` entries: not supported per a third-party reference, UNVERIFIED; the official page only shows stdio |
| `preferences` | object, app-managed (e.g. `sidebarMode`, `quickEntryShortcut`, trusted folders) | UNVERIFIED (third-party). Present in real files. Do not edit; preserve |
| `coworkUserFilesPath` | string | UNVERIFIED (third-party) |
| `chromiumFlags` | per third-party citing release notes | UNVERIFIED |
| other keys (`features`, `claudeAiUrl`, `globalShortcut`) | | UNVERIFIED (reverse-engineered gist); preserve |

Behaviour: the app reads the file at launch; "completely quit Claude Desktop and restart it" after edits (VERIFIED). The app also rewrites the file when saving preferences (UNVERIFIED), so the file churns: use key-path patches, only touch `mcpServers.<name>`, and recommend the user quits Desktop first. No documented per-server `disabled` flag in this file (a third-party reference says none exists; UNVERIFIED), so disable = remove the entry; keep a stored copy in app history to allow re-enable.

MCP server add/remove route: editing `mcpServers` is the documented config mechanism (VERIFIED), so removing an entry and re-adding it later (with the same JSON) IS a supported edit; the Settings > Developer UI is the alternative. The only UNVERIFIED part is that no `disabled`/`enabled` flag exists, hence "disable" is implemented as remove plus re-add. Quit Desktop before writing. Names: letters, digits, hyphens, underscores recommended; others cannot be imported into Claude Code (`claude mcp add-from-claude-desktop` rejects them).

### 10.3 Extensions (`.mcpb`, formerly `.dxt`)

- Install (UI only, VERIFIED, support.claude.com article 10949351): Settings > Desktop app > Extensions "Manage" > Browse extensions > Install; custom: Advanced settings > Install Extension... and pick the `.mcpb`; or double-click or drag the file into the window (claude.com/docs/connectors/building/mcpb).
- Enable/disable/remove: no documented file or CLI route. The UI Extensions page is the supported route. File-level `isEnabled` toggle is UNVERIFIED, so the app treats extensions as **read-only** (list from `extensions-installations.json` and `Claude Extensions Settings/`, UNVERIFIED shapes; show state if parseable).
- Admin device keys (read-only, VERIFIED, claude.com/docs/connectors/custom/desktop-extensions-admin): `isDesktopExtensionEnabled`, `isDesktopExtensionDirectoryEnabled`, `isDesktopExtensionSignatureRequired`, `developerModeEnabled`, `isLocalDevMcpEnabled`. Org allowlist can set installed extensions to Disabled and "Not allowed in your current organization".
- Desktop also loads plugins/skills via its own Plugins UI; those are not in `claude_desktop_config.json`. Code tab sessions of Desktop use Claude Code's config (`~/.claude.json`, `.mcp.json`, settings) plus the Desktop file (third-party claim for the Desktop file part, UNVERIFIED).

Source: https://modelcontextprotocol.io/docs/develop/connect-local-servers, https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop, https://claude.com/docs/connectors/building/mcpb, https://claude.com/docs/connectors/custom/desktop-extensions-admin, https://claude.com/docs/third-party/claude-desktop/extensions

## 11. Action matrix (what the app may do)

| Object | Read | Enable / disable | Add / remove | Basis |
| --- | --- | --- | --- | --- |
| Settings keys (sec. 3) | yes | n/a (edit value) | n/a | JSON key patch, VERIFIED |
| Plugin | settings + `installed_plugins.json` + `claude plugin list --json` | `claude plugin enable\|disable --scope`, fallback `enabledPlugins` patch | `claude plugin install\|uninstall`, marketplace add/remove | VERIFIED CLI |
| Skill | folder | `skillOverrides` patch | create/delete folder | VERIFIED |
| Agent / command | file | none documented | create/delete file | VERIFIED (files) |
| MCP (project `.mcp.json`) | file | `enabledMcpjsonServers` / `disabledMcpjsonServers` patch | `claude mcp add\|remove --scope project` or edit file | VERIFIED |
| MCP (user / local) and claude.ai connectors, per project | `~/.claude.json` key paths | patch `projects[path].disabledMcpServers` / `enabledMcpServers` (both kept consistent) | `claude mcp add\|add-json\|remove` (servers only) | VERIFIED CLI; toggle owner-confirmed (Exo) |
| Desktop MCP server | `mcpServers` | emulate by remove entry and re-add the stored entry (supported edit; no flag known) | edit `mcpServers`, restart Desktop | add/remove/re-add VERIFIED; flag absence UNVERIFIED |
| Desktop extension | UNVERIFIED shapes | UI only | UI only | read-only in app |
| Managed policy (any) | yes | no | no | read-only |

## 12. Gaps and UNVERIFIED register

1. schemastore `claude-code-settings.json` not consulted (proxy 403). Key types for the long tail (section 3.2) not captured; `preferredNotifChannel` values unlisted.
2. `~/.claude.json` runtime key names (9.2) rest on a GitHub issue and community gists; official docs list only categories.
3. Per-project `disabledMcpServers` / `enabledMcpServers` write route (7.4): documented as storage only; supported per owner confirmation (Exo), not per public docs.
4. Key-only plugin install (setting `enabledPlugins` without CLI) behaviour: the docs say settings declare, CLI/session fetch. Treat as UNVERIFIED for install; toggling an already-installed plugin via the key is documented.
5. Desktop: `preferences` and other top-level keys, extension file layout and `isEnabled` flag, remote `url` servers in the Desktop file, `CLAUDE_USER_DATA_DIR`, `chromiumFlags`: third-party only.
6. Hook per-event payloads and exit codes not captured (hooks page truncated at 100k chars); not needed for the form.
7. Summaries of long pages came through a fetch summariser; quoted sentences marked "verbatim" came from raw page text (settings, settings-reference global config, plugin CLI reference, loading, claude-directory, MCP quickstart, Desktop 3P extensions). Re-verify any value the app hard-codes against the live page before shipping.
8. Version drift: docs reference model IDs `claude-sonnet-5`, `claude-opus-5-5`, effort level `xhigh`, and many "requires vX" keys. Build the form permissively (free-text model, unknown-key passthrough).
