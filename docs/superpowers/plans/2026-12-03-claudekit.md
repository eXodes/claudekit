# ClaudeKit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude artifact app (macOS, installed) that shows, edits, checks, and versions every Claude config layer (Code global, projects, Desktop), with a browser landing page when not installed.

**Architecture:** Svelte 5 UI on top of a pure TypeScript core (`src/lib/`). The core never touches `claude.use` directly: it takes a `Host` (fs, home dir, trash, exec), so tests run in Node against an in-memory host and the app runs against the real `desktop` API. History is a content-addressed blob store plus an append-only `log.jsonl`. Vite inlines everything into one `index.html`, published with `publish_files`.

**Tech Stack:** Svelte 5 (runes), TypeScript, Vite, `vite-plugin-singlefile`, Vitest. No runtime dependencies beyond Svelte. No CDN.

**Spec:** `docs/superpowers/specs/2026-12-03-claude-config-app-design.md`

## Global Constraints

- App name constant `APP_NAME = "ClaudeKit"`; also the HTML `<title>`.
- macOS only for v1. All OS paths come from `src/lib/platform/paths.ts`.
- Manifest: `<script type="application/json" id="claude-artifacts-manifest">{"permissions": ["full-access"]}</script>`. Capabilities declared after first publish: `{desktop: {}, sample: {}}`.
- Never load remote scripts. Never render config values or Claude output with `{@html}`.
- Delete files only with `shell.trashItem`; never `fs.rm` on user files. If trashing fails, report it.
- `window.setOptions` once per load with a constant object.
- Text files over `262144` bytes (256 KB) and binaries are not tracked.
- Drift poll default `10000` ms.
- History entry `source` is exactly one of `baseline | editor | preferences | claude | drift | restore`.
- Redaction placeholder string: `"‹redacted›"`.
- Every desktop call is caught; failures show which feature is unavailable.
- Code style: terse, native Web APIs, no comments except for non-obvious edge cases.

## Review Focus

1. **Symlinked config files** (dotfile managers like stow): writing via temp + rename must write through to the real target, not replace the link with a regular file. Pinned in Task 6.
2. **JSON formatting after a key-path patch:** indent style (2 spaces, 4 spaces, tabs) and trailing newline are preserved, so the diff shows only the changed key. Pinned in Task 5.
3. **Malformed JSON in a tracked file at launch:** the scan still completes, the file is shown with an `invalid-json` error, the baseline stores its raw text, and editing it as text still works. Pinned in Tasks 7 and 10.
4. **Churn between read and write on `~/.claude.json`:** an unrelated key changed by Claude Code after the edit began is preserved by the write. Pinned in Task 6.
5. **A tracked file or project folder deleted outside the app:** drift records `after: null`, the project shows as missing, and nothing throws. Pinned in Tasks 8 and 7.

---

### Task 1: Scaffold, build to one file, landing page

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `svelte.config.js`, `index.html`, `src/main.ts`, `src/App.svelte`, `src/pages/Landing.svelte`, `src/lib/platform/desktop.d.ts` (copy of the `desktop.d.ts` from `describe_capabilities` with `capability: "desktop", types: true`), `src/lib/platform/claude.ts`, `src/lib/app.ts`, `.gitignore`
- Test: `tests/build.test.ts`

**Interfaces:**
- Produces: `APP_NAME` in `src/lib/app.ts`; `getDesktop(): Promise<ClaudeDesktop | null>` in `src/lib/platform/claude.ts` (wraps `claude.use("desktop")`); `isInstalled(d): boolean` (`!!d?.fs`).

- [ ] **Step 1:** `git init` in `/home/claude`, create the Vite + Svelte 5 + TS project, add `vite-plugin-singlefile` and `vitest`. `.gitignore`: `node_modules`, `dist`.
- [ ] **Step 2: Write the failing test** `tests/build.test.ts`: runs `vite build`, then asserts `dist/index.html` exists, contains `<title>ClaudeKit</title>`, contains `id="claude-artifacts-manifest"` with `"full-access"`, and contains no `<script src=` or `<link rel="stylesheet" href=`.
- [ ] **Step 3:** Run `npx vitest run tests/build.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** `index.html` (title + manifest tag), `main.ts` (mount `App`), `App.svelte` (if `!isInstalled(desktop)` render `Landing`, else a placeholder "Loading config…").
  `Landing.svelte` content per spec section 9: what ClaudeKit is, one line for each of the six features, why it needs full access, "macOS now, Windows planned". Button logic: `install.state()` `"available"` → **Install** (`install.request()`); `"installed"` and `install.open` → **Open in app**; else the line "ClaudeKit works only as an installed app. Install it from the Claude desktop app on macOS." Re-run `offer` on the promise result as in the `desktop.d.ts` example.
- [ ] **Step 5:** Run the test. Expected: PASS.
- [ ] **Step 6: Commit** `feat: scaffold ClaudeKit with landing page`.

### Task 2: Config reference (research)

**Files:**
- Create: `docs/claude-config-reference.md`

**Interfaces:**
- Produces: the reference that Tasks 7, 11, 12, 14 and 16 cite for file names, key names, precedence order, and CLI commands.

- [ ] **Step 1:** From current docs (docs.claude.com Claude Code settings, hooks, plugins, MCP, memory pages; Claude Desktop MCP/extensions docs), record:
  - Every Claude Code settings file location and the **precedence order**.
  - Settings keys with types and allowed values for the Preferences form (at least `model`, effort setting name, `permissions.defaultMode`, `enabledPlugins`, hooks shape, `env`).
  - Agent frontmatter fields (`model`, etc.).
  - How plugins, skills and MCP servers are enabled, disabled, added and removed (settings keys and/or `claude plugin` / `claude mcp` CLI commands).
  - Which `~/.claude.json` keys hold config (user `mcpServers`, `projects[path].mcpServers`, etc.).
  - `claude_desktop_config.json` keys for MCP servers and extensions, and how extensions are enabled or disabled.
- [ ] **Step 2:** Mark anything the docs don't confirm as `UNVERIFIED`. Later tasks treat `UNVERIFIED` actions as read-only.
- [ ] **Step 3: Commit** `docs: Claude config reference`.

### Task 3: Host abstraction and memory host

**Files:**
- Create: `src/lib/platform/host.ts`, `src/lib/platform/desktop-host.ts`, `src/lib/platform/paths.ts`, `tests/support/memory-host.ts`
- Test: `tests/platform/memory-host.test.ts`, `tests/platform/paths.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface Host {
    home: string
    read(path: string): Promise<string | null>            // null if missing
    write(path: string, data: string): Promise<void>      // creates parent dirs
    rename(from: string, to: string): Promise<void>
    realpath(path: string): Promise<string>
    stat(path: string): Promise<{ size: number; mtimeMs: number; isDir: boolean; isLink: boolean } | null>
    list(dir: string): Promise<{ name: string; isDir: boolean; isFile: boolean }[]>
    trash(path: string): Promise<void>
    exec(cmd: string, cwd?: string): Promise<{ stdout: string; stderr: string; code: number | null }>
    now(): number
  }
  createDesktopHost(d: ClaudeDesktop): Promise<Host>     // home from os.homedir()
  createMemoryHost(files?: Record<string, string>, links?: Record<string, string>): Host & { files: Map<string,string> }
  paths(home: string): { appData: string; claudeDir: string; claudeJson: string; desktopConfig: string }
  ```
  macOS values: `appData = ~/Library/Application Support/ClaudeKit`, `desktopConfig = ~/Library/Application Support/Claude/claude_desktop_config.json`.
- [ ] **Step 1: Write failing tests:** memory host round-trips `write`/`read`; `read` of a missing path → `null`; `realpath` follows `links`; `trash` removes and records the path in `host.trashed`. `paths("/Users/exo")` returns the four exact strings above.
- [ ] **Step 2:** Run `npx vitest run tests/platform`. Expected: FAIL.
- [ ] **Step 3: Implement.** `desktop-host` maps to `d.fs`/`d.shell.trashItem`/`d.childProcess.exec`, turning `ENOENT` into `null`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat: host abstraction`.

### Task 4: Hashing, line diff, history store

**Files:**
- Create: `src/lib/history/hash.ts`, `src/lib/history/diff.ts`, `src/lib/history/store.ts`
- Test: `tests/history/diff.test.ts`, `tests/history/store.test.ts`

**Interfaces:**
- Consumes: `Host`, `paths(home).appData`.
- Produces:
  ```ts
  sha256(text: string): Promise<string>                   // hex, crypto.subtle
  lineDiff(a: string, b: string): { op: "=" | "+" | "-"; line: string }[]
  type Source = "baseline" | "editor" | "preferences" | "claude" | "drift" | "restore"
  type FileChange = { path: string; keyPath?: string[]; before: string | null; after: string | null }  // blob hashes
  type Entry = { id: string; ts: number; source: Source; files: FileChange[]; prompt?: string; note?: string }
  class HistoryStore {
    static open(host: Host, dir: string): Promise<HistoryStore>
    put(content: string): Promise<string>                 // returns hash, idempotent
    get(hash: string): Promise<string>
    append(e: Omit<Entry, "id" | "ts">): Promise<Entry>   // appends to log.jsonl, updates state.json
    entries(): Promise<Entry[]>                           // newest first
    known(path: string, keyPath?: string[]): string | null  // last-known hash from state.json
    prune(opts: { maxAgeDays?: number; maxEntries?: number }): Promise<number>  // returns blobs removed
  }
  ```
  `state.json` key: `path` or `path#key.path`.
- [ ] **Step 1: Write failing tests:** `lineDiff("a\nb\nc","a\nx\nc")` → `[=a, -b, +x, =c]`; empty-to-text and text-to-empty cases. Store: `put` twice returns the same hash and writes one blob; `append` then `entries()` returns it with `id` and `ts`; `known()` reflects the latest `after`; a re-opened store (same memory host) still sees entries; `prune({maxEntries:1})` keeps the newest entry and removes blobs only it doesn't reference.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** `lineDiff` is LCS-based (Myers or DP; files are small).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: history store and diff`.

### Task 5: JSON key-path utilities

**Files:**
- Create: `src/lib/json/keypath.ts`
- Test: `tests/json/keypath.test.ts`

**Interfaces:**
- Produces:
  ```ts
  getAt(obj: unknown, path: string[]): unknown
  setAt(obj: unknown, path: string[], value: unknown): unknown   // returns new object; value undefined deletes
  detectFormat(text: string): { indent: string; trailingNewline: boolean }
  stringify(obj: unknown, fmt: { indent: string; trailingNewline: boolean }): string
  parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: string }
  ```
- [ ] **Step 1: Write failing tests:** `setAt` on nested and missing paths; deleting a key. **Review Focus 2:** for inputs indented with 2 spaces, 4 spaces, and tabs, with and without a trailing newline, `stringify(setAt(parse(t), ["a"], 2), detectFormat(t))` differs from `t` only on the `a` line (assert with `lineDiff` from Task 4: exactly one `-` and one `+`).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: json key-path utils`.

### Task 6: Safe writes

**Files:**
- Create: `src/lib/write.ts`
- Test: `tests/write.test.ts`

**Interfaces:**
- Consumes: `Host`, `HistoryStore`, `keypath`, `sha256`.
- Produces:
  ```ts
  type WriteResult = { ok: true; entry: Entry } | { ok: false; reason: "conflict" | "invalid" | "io"; message: string; current?: string }
  writeText(ctx: Ctx, path: string, next: string, baseHash: string | null, source: Source, extra?: { prompt?: string }): Promise<WriteResult>
  writeJsonKey(ctx: Ctx, path: string, keyPath: string[], next: unknown, baseValue: unknown, source: Source, extra?: { prompt?: string }): Promise<WriteResult>
  type Ctx = { host: Host; store: HistoryStore; validate?: (path: string, text: string) => string | null }  // returns error or null
  ```
  Order: resolve `realpath` → re-read → check base (whole-file hash for text; `getAt` deep-equal for JSON) → build next text → validate → `put` before and after blobs → write to `<real>.claudekit-tmp` → `rename` onto `<real>` → `append` entry. On any failure nothing is written and no entry is appended.
- [ ] **Step 1: Write failing tests:**
  - text write with a stale `baseHash` → `{ok:false, reason:"conflict", current}`; file unchanged.
  - invalid JSON result → `reason:"invalid"`; file unchanged; no entry.
  - **Review Focus 4:** a file `{"a":1,"b":1}`; begin an edit of `a` (base `1`), then change `b` to `2` on the host, then `writeJsonKey(..., ["a"], 5, 1, ...)` → ok, file has `a:5` and `b:2`.
  - JSON conflict only when the target key changed: change `a` to `9` before the write → `conflict`.
  - **Review Focus 1:** with `links: {"~/.claude/settings.json": "~/dotfiles/claude/settings.json"}`, after a write the link still resolves, and the dotfiles target holds the new content.
  - success appends an entry whose `files[0]` has correct `before`/`after` hashes and `source`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: safe validated writes`.

### Task 7: Scan sources and build the config model

**Files:**
- Create: `src/lib/scan/tracked.ts`, `src/lib/scan/model.ts`, `src/lib/scan/projects.ts`
- Test: `tests/scan/*.test.ts` (fixtures in `tests/fixtures/home/` built from `docs/claude-config-reference.md`)

**Interfaces:**
- Consumes: `Host`, `paths`, `parseJson`, `getAt`, config reference.
- Produces:
  ```ts
  type Layer = "desktop" | "global" | "project-shared" | "project-local" | "managed" | "plugin"
  type Tracked = { path: string; layer: Layer; project?: string; mode: "text" | "json"; keyPaths?: string[][] }  // keyPaths only for ~/.claude.json (and Desktop config if needed)
  type Kind = "setting" | "hook" | "mcp" | "plugin" | "skill" | "agent" | "command" | "memory" | "extension"
  type Item = { id: string; kind: Kind; name: string; layer: Layer; project?: string; file: string; keyPath?: string[]; value: unknown; readonly: boolean; fromPlugin?: string; error?: string }
  suggestProjects(host: Host): Promise<{ path: string; exists: boolean }[]>    // from ~/.claude.json
  listTracked(host: Host, projects: string[], includeDesktop: boolean): Promise<Tracked[]>
  buildModel(host: Host, tracked: Tracked[]): Promise<{ items: Item[]; missingProjects: string[] }>
  ```
  `listTracked` skips `node_modules`, `.git`, gitignored paths (simple root `.gitignore` match is enough for v1), binaries (NUL byte in the first 8 KB), and files over 262144 bytes. Plugin-contributed items: `layer:"plugin"`, `readonly:true`, `fromPlugin` set. Managed files: `readonly:true`.
- [ ] **Step 1: Write failing tests:** fixture home → expected items for each kind and layer; nested `CLAUDE.md` found, `node_modules/x/CLAUDE.md` not; 300 KB file and a binary skipped; `suggestProjects` marks a removed folder `exists:false`. **Review Focus 3:** a fixture `settings.json` holding `{ "model": ` → `buildModel` resolves, includes an item with `error` starting `invalid-json`, and the other items are still present. **Review Focus 5:** a tracked project whose folder is gone → listed in `missingProjects`, no throw.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: config scan and model`.

### Task 8: Baseline and drift detection

**Files:**
- Create: `src/lib/history/drift.ts`
- Test: `tests/history/drift.test.ts`

**Interfaces:**
- Consumes: `Tracked`, `HistoryStore`, `getAt`, `sha256`.
- Produces:
  ```ts
  snapshotUnit(host: Host, t: Tracked): Promise<{ path: string; keyPath?: string[]; content: string | null }[]>  // per file, or per keyPath for keyed files
  ensureBaseline(host: Host, store: HistoryStore, tracked: Tracked[]): Promise<Entry | null>  // only when the log is empty
  detectDrift(host: Host, store: HistoryStore, tracked: Tracked[]): Promise<Entry | null>      // one "drift" entry or null
  ```
- [ ] **Step 1: Write failing tests:** baseline is created once, then never again; editing a file on the host → one `drift` entry with the right before/after; **Review Focus 5:** deleting a tracked file → `after: null`; a new file appearing → `before: null`; changing a non-config key of `~/.claude.json` (e.g. `numStartups`) → `null` (no drift); changing `mcpServers` there → drift with `keyPath:["mcpServers"]`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: baseline and drift`.

### Task 9: Restore

**Files:**
- Create: `src/lib/history/restore.ts`
- Test: `tests/history/restore.test.ts`

**Interfaces:**
- Consumes: `HistoryStore`, `writeText`, `writeJsonKey`, `host.trash`.
- Produces:
  ```ts
  type RestorePlan = { changes: { path: string; keyPath?: string[]; current: string | null; target: string | null; touchesSecret: boolean }[] }
  planRestore(ctx: Ctx, entryId: string, scope: { path?: string; keyPath?: string[] } | "all"): Promise<RestorePlan>
  applyRestore(ctx: Ctx, plan: RestorePlan): Promise<WriteResult>   // one "restore" entry
  ```
  "all" means the state of every tracked unit as of that entry (replay `after` hashes up to it). `target: null` → `host.trash`. `touchesSecret` is true when any redactable key path (Task 13's `isSecretPath`) differs.
- [ ] **Step 1: Write failing tests:** single-file restore writes the old content and appends `source:"restore"`; restoring the restore brings back the newer content; point-in-time restore over three files; a file absent at that point → trashed (`host.trashed` contains it); plan for an entry that changes `mcpServers.x.env.TOKEN` → `touchesSecret: true`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** (Use a stub `isSecretPath` until Task 13 lands, then import it.)
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: restore`.

### Task 10: Checks

**Files:**
- Create: `src/lib/checks/index.ts`, one file per check in `src/lib/checks/`
- Test: `tests/checks/*.test.ts`

**Interfaces:**
- Consumes: `Item[]`, `Host`.
- Produces:
  ```ts
  type Finding = { check: string; severity: "error" | "warning" | "info"; itemId: string; message: string }
  type Check = { id: string; run(items: Item[], host: Host): Promise<Finding[]> }
  runChecks(items: Item[], host: Host, disabled: string[]): Promise<Finding[]>
  ```
  Check ids and severities: `invalid-json` (error, also covers invalid YAML frontmatter), `hook-missing-script` (error), `mcp-duplicate` (warning), `setting-shadowed` (info), `plugin-unused` (info), `unknown-setting` (warning; known keys from the config reference).
- [ ] **Step 1: Write failing tests:** one positive and one negative case per check; **Review Focus 3:** an item with `error:"invalid-json…"` → one `invalid-json` finding, and the other checks skip that item without throwing; `disabled:["mcp-duplicate"]` suppresses it.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: local checks`.

### Task 11: Effective matrix and map graph

**Files:**
- Create: `src/lib/views/effective.ts`, `src/lib/views/graph.ts`
- Test: `tests/views/effective.test.ts`, `tests/views/graph.test.ts`

**Interfaces:**
- Consumes: `Item[]`, precedence from the config reference.
- Produces:
  ```ts
  type Column = "desktop" | "global" | "project-shared" | "project-local"
  type Row = { key: string; kind: Kind; cells: Partial<Record<Column, { itemId: string; value: unknown }>>; winner?: Column; flags: ("duplicate" | "conflict")[] }
  effective(items: Item[], project: string): Row[]
  type Node = { id: string; label: string; group: "layer" | "project" | "plugin" | "mcp" }
  type Edge = { from: string; to: string; kind: "provides" | "overrides" | "duplicates" }
  graph(items: Item[], filter: { project?: string }): { nodes: Node[]; edges: Edge[] }
  layout(g: { nodes: Node[]; edges: Edge[] }, width: number): Record<string, { x: number; y: number }>  // layered, deterministic
  ```
- [ ] **Step 1: Write failing tests:** a `model` set in global and project-local → `winner:"project-local"`; the same MCP name in desktop and global → `duplicate` flag; graph with a project filter excludes other projects; plugin → hook `provides` edge; `layout` is stable across runs.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: effective matrix and graph`.

### Task 12: Toggle actions (plugins, skills, MCP, extensions)

**Files:**
- Create: `src/lib/actions.ts`
- Test: `tests/actions.test.ts`

**Interfaces:**
- Consumes: `writeJsonKey`, `host.exec`, config reference.
- Produces:
  ```ts
  type Action = "enable" | "disable" | "add" | "remove"
  availableActions(item: Item): Action[]       // [] for UNVERIFIED mappings
  runAction(ctx: Ctx, item: Item, action: Action, input?: Record<string, string>): Promise<WriteResult>
  ```
  Prefer settings-key edits through `writeJsonKey` (versioned). Use `host.exec` with the `claude` CLI only where the reference says a CLI command is the supported route; after an exec, run `detectDrift` and relabel that entry `source:"editor"` with `note` set to the command.
- [ ] **Step 1: Write failing tests:** disabling a plugin flips its `enabledPlugins` entry (or whatever the reference records) and appends one entry; an `UNVERIFIED` mapping returns `[]`; remove of an MCP server deletes only that key path.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: toggle actions`.

### Task 13: Redaction

**Files:**
- Create: `src/lib/claude/redact.ts`
- Test: `tests/claude/redact.test.ts`

**Interfaces:**
- Produces:
  ```ts
  isSecretPath(keyPath: string[], extraPatterns?: string[]): boolean
  redactValue(v: unknown, keyPath?: string[], extra?: string[]): unknown   // deep; replaces with "‹redacted›"
  redactText(s: string): string                                           // markdown, commands, args
  mergeProposal(real: unknown, proposed: unknown, keyPath?: string[], extra?: string[]): { ok: true; value: unknown } | { ok: false; message: string }
  ```
  Key rule: any path through `env` or `headers`, or a key matching `/token|key|secret|password|auth/i` (plus `extra`). Value rule: prefixes `sk-`, `ghp_`, `gho_`, `github_pat_`, `xox`, `AKIA`, `glpat-`; `--x=value` and `KEY=value` where the name matches the key rule; URL userinfo and query params matching the key rule.
- [ ] **Step 1: Write failing tests:** `env.API_KEY` redacted; `args:["--api-key=sk-abc"]` → `["--api-key=‹redacted›"]`; `https://u:p@h/x?token=t` → userinfo and token redacted; Markdown with `ghp_123…` redacted; `mergeProposal` keeps the real value where the placeholder came back unchanged; a proposal that sets a secret path to a new value → `ok:false`; `isSecretPath(["mcpServers","x","env","T"])` → true.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** Then replace the Task 9 stub import.
- [ ] **Step 4:** Run `npx vitest run`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: redaction`.

### Task 14: App preferences

**Files:**
- Create: `src/lib/prefs.ts`
- Test: `tests/prefs.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type Prefs = {
    claude: { modelTier: "quick" | "default" | "complex"; model?: string; effort?: "low" | "medium" | "high" }
    projects: string[]; includeDesktop: boolean
    disabledChecks: string[]; driftMs: number
    retention: { maxAgeDays?: number; maxEntries?: number }
    redactPatterns: string[]
  }
  DEFAULT_PREFS: Prefs  // modelTier "default", projects [], includeDesktop true, disabledChecks [], driftMs 10000, retention {}, redactPatterns []
  loadPrefs(host: Host, appData: string): Promise<Prefs>   // merges file over defaults; bad file → defaults
  savePrefs(host: Host, appData: string, p: Prefs): Promise<void>
  ```
- [ ] **Step 1: Write failing tests:** missing file → defaults; partial file merges; corrupt file → defaults; save then load round-trips.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: app preferences`.

### Task 15: App shell, boot, Home page

**Files:**
- Create: `src/lib/state.svelte.ts`, `src/lib/router.svelte.ts`, `src/components/Sidebar.svelte`, `src/components/Tree.svelte`, `src/components/Inspector.svelte`, `src/components/Editor.svelte`, `src/components/DiffView.svelte`, `src/pages/Home.svelte`, `src/lib/icon.ts`
- Modify: `src/App.svelte`
- Test: `tests/ui/state.test.ts`

**Interfaces:**
- Consumes: everything in `src/lib/`.
- Produces:
  ```ts
  // state.svelte.ts: a single runes store
  const app: { host: Host; store: HistoryStore; prefs: Prefs; items: Item[]; findings: Finding[]; missingProjects: string[]; selected?: string; refresh(): Promise<void> }
  boot(d: ClaudeDesktop): Promise<void>      // host, prefs, onboarding if prefs.projects empty, baseline, scan, checks, drift interval
  route: { page: "home" | "map" | "effective" | "timeline" | "ask" | "preferences"; param?: string }  // from location.hash
  drawIcon(size: number): string            // PNG data URL
  ```
  Boot order: `setIcon(drawIcon(256))` → `window.setOptions({ titleBarStyle: "hiddenInset", dragHeight: 36, width: 1200, height: 780, minWidth: 900, minHeight: 600 })` → host → prefs → onboarding (if `prefs.projects` empty, show the `suggestProjects` checklist; the person may skip it) → `ensureBaseline` → `store.prune(prefs.retention)` when either limit is set → `refresh` → `setInterval(detectDrift → refresh, prefs.driftMs)`.
  Home: tree grouped Desktop / Global / Projects → kind; inspector shows value, file, `fromPlugin`, "overridden by" (from `effective`), findings; actions are Edit (non-readonly text/JSON), the `availableActions` buttons, and History (Timeline filtered by `param=file`). Editor: textarea, live `parseJson`/frontmatter validation, Save calls `writeText`/`writeJsonKey`, and a conflict shows the current content with Reload.
- [ ] **Step 1: Write failing test** `tests/ui/state.test.ts`: `boot` against a memory-backed fake desktop (`fs` mapped to `createMemoryHost`) produces items, findings, and exactly one baseline entry; a second `boot` adds no baseline.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** the state, router, and components.
- [ ] **Step 4:** Run the tests and `npx vite build`. Expected: PASS, build succeeds.
- [ ] **Step 5: Commit** `feat: app shell and home`.

### Task 16: Map, Effective, Timeline pages

**Files:**
- Create: `src/pages/Map.svelte`, `src/pages/Effective.svelte`, `src/pages/Timeline.svelte`, `src/components/RestoreDialog.svelte`

**Interfaces:**
- Consumes: `graph`/`layout`, `effective`, `HistoryStore.entries`, `lineDiff`, `planRestore`/`applyRestore`.
- Map: SVG from `layout`, a project filter (defaults to the first tracked project), and clicking a node sets `selected` and goes Home.
- Effective: a project picker and the matrix, with the winner cell marked and flags shown; clicking a cell goes Home.
- Timeline: newest first, with a source label, files, and an expandable `DiffView`. "Restore file" and "Restore to here" open `RestoreDialog`, which shows every change's diff, a secret warning when `touchesSecret` ("This restores an older secret. It may have been rotated."), and one Restore button.

- [ ] **Step 1:** Implement the three pages.
- [ ] **Step 2:** Run `npx vite build`. Expected: success. Run `npx vitest run`. Expected: PASS.
- [ ] **Step 3: Commit** `feat: map, effective, timeline`.

### Task 17: Ask Claude and Preferences pages

**Files:**
- Create: `src/lib/claude/tools.ts`, `src/pages/Ask.svelte`, `src/pages/Preferences.svelte`, `src/components/ProposalCard.svelte`
- Test: `tests/claude/tools.test.ts`

**Interfaces:**
- Consumes: `claude.use("sample")`, `redactValue`/`redactText`/`mergeProposal`, `Item`, `Finding`, `writeText`/`writeJsonKey`, `Prefs`, config reference.
- Produces:
  ```ts
  type Proposal = { itemId: string; file: string; keyPath?: string[]; before: string; after: string; reason: string }
  type SampleTool = { name: string; description: string; inputSchema?: object; execute(input: any): Promise<unknown> }  // shape from the sample capability
  makeTools(getState: () => { items: Item[]; findings: Finding[] }, onPropose: (p: Proposal) => void, extra: string[]): SampleTool[]
  // tools: list_items, read_item (redacted), list_findings, propose_change (validates with mergeProposal, never writes)
  ```
  Ask page: free-form input (Enter sends), streamed text via `onText`, `ProposalCard` per proposal with a diff and Apply / Discard. Apply calls `writeText`/`writeJsonKey` with `source:"claude"` and `prompt` set. `sample` options come from `prefs.claude` (`model`/`effort` only when set, otherwise `modelTier`). `not_granted` hides the page's input with a one-line notice; `rate_limited` shows "Claude is busy. Try again in a minute." and doesn't retry. The first call happens on a click.
  Preferences, Claude settings section: fields from the config reference, a layer picker (Global / project shared / project local), "overridden by" warnings, and writes through `writeJsonKey` with `source:"preferences"`. Agent `model` edits frontmatter through `writeText`. This app section: every `Prefs` field, plus tracked projects (add from `suggestProjects`, add by path, remove).
- [ ] **Step 1: Write failing tests:** `read_item` output for an item with `env.TOKEN` contains `‹redacted›` and not the real value; `propose_change` that sets a secret path is rejected with a message and `onPropose` isn't called; a valid proposal calls `onPropose` with the real value preserved.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** the tools and both pages.
- [ ] **Step 4:** Run `npx vitest run` and `npx vite build`. Expected: PASS, build succeeds.
- [ ] **Step 5: Commit** `feat: ask claude and preferences`.

### Task 18: Publish and verify

- [ ] **Step 1:** Run `npx vitest run && npx vite build`. Expected: all PASS and `dist/index.html` present.
- [ ] **Step 2:** Call `mcp__claude-artifacts__guide` with topic `pages`, then `publish_files` with `[{as: "index.html", path: "/home/claude/dist/index.html"}]`, title `ClaudeKit`, icon `settings`.
- [ ] **Step 3:** `declare_capabilities` with `{desktop: {}, sample: {}}`.
- [ ] **Step 4:** Check the landing page with the `anthropic-skills:artifact-emulator` skill: the title, the feature list, "macOS now, Windows planned", and no console errors.
- [ ] **Step 5:** Hand Exo the install checklist: install from the Claude desktop app, allow full access, pick projects, confirm the baseline entry in Timeline, make a test edit, then restore it.
- [ ] **Step 6: Commit** `chore: publish v1`.
