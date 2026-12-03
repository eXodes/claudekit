# ClaudeKit: design

App name: **ClaudeKit** (keep it in one constant).
Date: 2026-12-03. Owner: Exo. Status: draft for approval.

## 1. Intent and why

One desktop app that shows, edits, and versions everything that shapes Claude on Exo's machine. The layers are connected (plugins add hooks and MCP servers, projects override global settings, Desktop and Code can both define the same MCP server), and today there is no single place to see them together. The app gives a bird's-eye view, safe edits by hand or by prompt, Claude-powered review, a full change log, and a time machine to roll back.

Primary user: Exo, personal use. Built as a Claude artifact app, installed from the Claude desktop app.

## 2. Goals

- See every Claude config item across three layers in one place, with where it comes from and what overrides it.
- Edit any item via an editor, a form (Preferences), or a prompt to the built-in Claude.
- Run cheap local checks continuously; run Claude review on demand.
- Log every change, including changes made outside the app.
- Restore any file or any whole point in time.

## 3. Non-goals

- No cloud sync, no multi-user, no sharing workflow.
- No Linux, web, or mobile runtime (artifact apps are macOS and Windows only).
- No managing Claude accounts, billing, or claude.ai settings.
- No always-on background capture while the app is closed.

## 4. Anti-goals (failure even if it "works")

- A write that corrupts a config file (invalid JSON, partial write, clobbered outside change).
- A secret (API key, token) sent to Claude.
- A restore that silently overwrites changes made outside the app.
- A Claude-proposed change applied without Exo seeing and approving the diff.
- Remote code loaded into a full-access app.

## 5. Constraints

- **Platform:** Claude artifact app, `desktop` capability with `full-access` permission (needs `fs`, `os`, `shell`). Also `sample` (built-in Claude). Read `desktop.d.ts` (via `describe_capabilities` with `types: true`) before writing desktop code; it is authoritative.
- **Full access** is granted per published version; every republish re-prompts. Batch releases.
- **No CDN scripts.** Everything is bundled into the published file(s).
- **Browser / Claude app view (not installed):** `desktop?.fs` is absent. Show the landing page only (section 9).
- **OS:** macOS and Windows. Branch on `os.platform()` for paths. On Windows, there is no Dock tile.
- **Window options:** call `window.setOptions` once per load with constant options (changing options reloads the page).
- **Deleting files:** use `shell.trashItem`, never `fs.rm`. If trashing fails, report it; do not fall back.
- **Untrusted text:** config values and Claude output are never markup (Svelte's default text binding covers this; never use `{@html}` on them).

## 6. Scope: what the app reads (option C, chosen by Exo)

Three layers. The builder must verify exact file names and settings precedence against current Claude Code and Claude Desktop docs at build time; the lists below are the intended coverage, not a frozen spec.

**Claude Code, global**
- `~/.claude/settings.json`, `~/.claude/settings.local.json` if present
- `~/.claude/CLAUDE.md`
- `~/.claude/agents/`, `commands/`, `skills/`, hooks config (in settings), installed plugins and their contributed hooks, skills, agents, commands, MCP servers
- `~/.claude.json` (user-scope MCP servers; known-projects map used for project discovery)

**Per project** (discovered from `~/.claude.json`, plus manual add/remove in Preferences)
- `CLAUDE.md` (root and nested), `CLAUDE.local.md` if present
- `.claude/settings.json`, `.claude/settings.local.json`, `.claude/agents|commands|skills/`
- `.mcp.json`

**Claude Desktop**
- `claude_desktop_config.json` (macOS `~/Library/Application Support/Claude/`, Windows `%APPDATA%\Claude\`): MCP servers, extensions, and other keys present

Managed/enterprise policy files: read-only and shown if present. Never written.

**Tracking granularity (builder-check call):**
- `~/.claude.json` is rewritten constantly by Claude Code (counters, history, account info). Track and version **only its config key paths**: user-scope `mcpServers`, per-project `mcpServers` and settings-like entries, and the projects list. Never store account details or counters in history. Apply the same key-path treatment to `claude_desktop_config.json` if it proves to churn.
- **JSON writes are key-path patches:** re-read the file, check that the target key path still has the value the edit was based on, patch only that path, write. Unrelated churn elsewhere in the file does not block the write.
- **Folder contents:** track text files only (config, Markdown, scripts). Skip binaries and anything over 256 KB.
- **Nested `CLAUDE.md`:** scan each tracked project's tree, skipping `node_modules`, `.git`, and gitignored paths.

**Plugins, skills, MCP servers, connectors/extensions (Exo's call):**
- Can be **added, removed, enabled and disabled** from the app. Their contents (a plugin's hooks, a skill's body, an MCP server's command) are **read-only** in the inspector.
- Rule of thumb: anything Claude Code or Claude Desktop lets you do through its settings, the app can do too. The builder maps these actions to the same config keys and commands the official tools use, from current docs.
- Plugin install folders are not tracked by history; the enable/disable/add/remove state in settings is.
- Per-project MCP on/off (Exo confirmed): each tracked project lists the MCP servers that apply (user, local, `.mcp.json`, and claude.ai connectors named only in the arrays). Enable/disable for user, local and connector entries patches `~/.claude.json` `projects[path].enabledMcpServers` / `disabledMcpServers` (both kept consistent, one history entry). These two key paths are the only `~/.claude.json` keys besides `mcpServers` the app writes; `.mcp.json` servers keep the `enabledMcpjsonServers` / `disabledMcpjsonServers` route.

**Projects (Exo's call):** opt-in. On first launch the app suggests projects from `~/.claude.json` (skipping paths that no longer exist and the home directory itself), and Exo ticks which to track. Preferences lets Exo add and remove tracked projects at any time.

**OS (Exo's call):** macOS first (daily driver). Windows is a later phase: keep paths behind one platform module, but test and ship macOS only for v1.

## 7. Approaches

| | Approach | Trade-off |
|---|---|---|
| A | Vanilla JS, no build, custom snapshot store | Smallest, zero deps; more hand-rolled UI state as pages grow |
| B | Vanilla JS, git-backed history | Proven diffs; needs git, fights user git config, Windows quoting |
| **C** | **Svelte, Vite-bundled to a single file, custom snapshot store** | **Picked by Exo:** reactive UI across six pages and room to grow; costs a build step per publish |

Why C: the app is interaction-heavy (tree, inspector, matrix, map, diffs, chat) and will keep growing. Svelte is Exo's home stack.

Decided details of C:
- Svelte 5 + Vite, inlined into one `index.html` (e.g. `vite-plugin-singlefile`). Plain Svelte, not SvelteKit. Hash-based routing for the six pages.
- Published with `publish_files`; then `declare_capabilities` with `{desktop: {}, sample: {}}`.
- History uses the custom snapshot store from approach A (section 11), not git.

## 8. Screens and navigation

Sidebar nav: **Home · Map · Effective · Timeline · Ask Claude · Preferences**. Home is the default route.

**Home: layered tree + inspector (layout B, chosen)**
- Left: tree grouped by layer (Desktop / Global / Projects → project name), then by kind (settings, hooks, MCP servers, plugins, agents, skills, commands, CLAUDE.md).
- Right: inspector for the selected item: value, source file and path, provenance ("from plugin X"), override links ("overridden by vax-asia"), check badges.
- Actions: Edit (settings, CLAUDE.md, user-owned agents/commands/skills), Ask Claude (scoped to this item), History (filtered timeline). Plugin, skill, MCP and connector items get Add / Remove / Enable / Disable instead of Edit.

**Map: connection graph (layout A, subpage)**
- Read-only SVG graph: layers, projects, plugins, MCP servers, with edges for "provides", "overrides", "duplicates".
- Defaults to a filtered view (one project + Global + Desktop) to stay readable; filter control to change.
- Clicking a node opens it on Home.

**Effective: matrix (layout C, subpage)**
- Pick a project. Rows are keys/items; columns are Desktop, Global, project shared, project local.
- Each cell shows the value or presence; the winning value is marked; duplicates and conflicts flagged.
- Clicking a cell opens it on Home.

**Timeline**
- Reverse-chronological entries (section 11). Each shows time, source, files, and an expandable diff.
- Restore a single file from an entry, or restore everything to an entry's point in time.

**Ask Claude**
- Free-form box for reviews and edit requests. Shows streamed answers.
- Claude proposes changes; each lands as a diff card with Apply / Discard. Nothing is written without Apply.

**Preferences**
- **Claude settings:** forms over real config keys (default model, effort, permission mode, per-agent `model` in agent frontmatter, other common keys). Layer picker chooses the target file (Global or a project; shared or local). Shows "overridden by" warnings. Writes go through the same validated write path and are logged. Build the field list from the current settings schema/docs, not from memory.
- **This app:** built-in Claude model tier or specific model, and effort; tracked projects (add/remove) and Desktop on/off; per-check toggles; drift-poll interval; snapshot retention; extra redaction patterns.
- App preferences are stored in the app data folder (section 11), not in Claude config.

**Editor**
- Used from Home. Text editing with live validation: JSON must parse and pass known-shape checks; Markdown files are free text; agent/skill frontmatter must parse as YAML.
- Editor component choice is left to the builder, bundled (no CDN). A plain textarea with validation is acceptable for v1.

## 9. Not-installed view (browser or Claude app)

When `desktop?.fs` is absent, render only a landing page:
- What the app is, the six features in one line each, a screenshot-style preview.
- Why it needs full access (reads and writes `~/.claude`, project config, Desktop config) and that it only works installed.
- Platform support stated plainly: **macOS now, Windows planned.**
- Primary button: **Install** when `install.state()` is `"available"`; **Open in app** (`install.open?.()`) when `"installed"`; otherwise a short note on why it can't be installed here.
- No config features run in this view.

## 10. Checks (local, deterministic)

Run on launch and after every detected change. Results show as badges on Home and items in a checks list. Initial set:
- Invalid JSON / YAML frontmatter
- Hook command referencing a missing script path
- Same MCP server name defined in more than one layer (Desktop vs Code vs project)
- Project setting shadowing a global one (info level)
- Plugin installed but disabled or unused (info level)
- Unknown settings keys (warning, against current schema)

Each check has an id, severity (error / warning / info), and can be toggled in Preferences. Adding a check should be a small, isolated change.

## 11. History and time machine (option 2, chosen by Exo)

**Storage:** app data folder (macOS `~/Library/Application Support/ClaudeKit/`, Windows `%APPDATA%\ClaudeKit\`):
- `blobs/<sha256>`: file contents, content-addressed (`crypto.subtle`).
- `log.jsonl`: append-only entries.
- `state.json`: last-known hash per tracked file.
- `prefs.json`: app preferences.

**Entry shape:** `{id, ts, source, files: [{path, before, after}], prompt?, note?}`. `before`/`after` are blob hashes or `null` (file absent). `source` is one of `baseline | editor | preferences | claude | drift | restore`.

**Capture:**
- First launch: one `baseline` entry with every tracked file.
- App writes: snapshot before, write, record `before`/`after`.
- Drift: on launch, and on an interval while open (default 10 s, configurable), compare tracked files to `state.json`; record differences as one `drift` entry ("changed outside app"). Use a file watcher instead of polling if `desktop.d.ts` offers one.
- New files appearing in tracked locations are picked up by drift.

**Safe writes:**
- JSON files: key-path patch (section 6). The write is refused only if the target key path itself changed since the edit began.
- Text files (Markdown, scripts): check the whole file's current hash against the hash the edit was based on. If it differs, refuse, record the drift, and show the new state so Exo can redo the edit.
- Validate before writing; write via temp file + rename where the API allows. On any failure, write nothing.
- `writeFile`/`rename` replace silently: always check existence first when creating.

**Restore:**
- Single file or whole point in time. Show the full diff of what will change and wait for a button press.
- A restore is itself an entry (`source: restore`), so it can be undone.
- Restoring to "file absent" moves the file to trash with `shell.trashItem`.

**Retention:** keep everything by default; Preferences can set a cap (by age or count). Pruning removes unreferenced blobs.

## 12. Built-in Claude (`sample`)

- **On demand only.** Local checks are always on; Claude review runs when Exo asks (Ask Claude page, or "Ask Claude" on an item).
- Model tier / specific model and effort come from Preferences.
- Expose page functions as tools: list items, read item (redacted), read checks, propose change. "Propose change" returns a diff card; it never writes.
- **Redaction before anything reaches Claude:**
  - By key: values under MCP `env` and `headers`, and any key matching token/key/secret/password/auth patterns (plus Preferences patterns).
  - By value: known token prefixes (`sk-`, `ghp_`, `xox`, etc.), `--flag=value` and `key=value` secrets inside args, hook commands and URLs, and URL credentials/query tokens. Markdown files are scanned the same way.
  - Redacted values become a placeholder. A placeholder that comes back unchanged keeps the real value. Any proposal that sets a redacted field itself is rejected with a message.
- **History at rest** keeps real values in plain text, the same exposure as the config files themselves. Restoring an entry that changes a redacted field shows a warning ("this restores an older secret; it may have been rotated").
- Handle `not_granted` (hide Claude features), `rate_limited` (back off, no loop), and partial text on errors.
- The first `sample` call prompts for consent; trigger it from a click.

## 13. Desktop integration

- Manifest permissions: `["full-access"]` only for v1.
- Set the app icon on load (256 px canvas → PNG data URL via `app.dock.setIcon`).
- Constant `window.setOptions` once per load.
- Catch every desktop call; show which feature is unavailable and keep the rest working.

## 14. Left to the builder

- Component structure, state management (Svelte runes/stores), styling approach.
- Diff algorithm and rendering.
- Editor component (textarea or a bundled editor).
- Graph layout for Map (hand-rolled layered layout is fine).
- Exact Preferences field list, from current docs.
- Project/file layout of the source repo, test setup.
- App name constant and icon design.
