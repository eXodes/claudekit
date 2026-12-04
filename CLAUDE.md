# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

ClaudeKit: a Svelte 5 + TypeScript app that ships as a single self-contained `dist/index.html`, published as a Claude artifact and installed as a macOS desktop app ("Install as app", `desktop` + `sample` capabilities). It reads, edits, checks and versions real Claude Code / Claude Desktop config files on the user's machine. README.md has the full read/write path table.

Published artifact: https://claude.ai/artifact/WPr38mLgzKMiyy4oZSf6kC (preview: https://claude.ai/artifact/DeK2xbVmu7RgqQmR7vXacb). CI (`.github/workflows/ci.yml`) runs the gates. Two Claude Code cloud scheduled tasks with GitHub triggers publish: PRs into `main` (opened, synchronize, reopened) go to preview (titled "Preview ClaudeKit", built with `VITE_APP_NAME="Preview ClaudeKit"`), pushes to `main` go live. Manual fallback: the `publish-artifact` skill (`/publish-artifact preview|live`). Design: `docs/superpowers/specs/2026-12-04-artifact-deploy-design.md`.

## Commands

```sh
npm ci
npm run check                         # svelte-check; must be 0 errors and 0 warnings
npx vitest run                        # all unit tests (tests/**/*.test.ts)
npx vitest run tests/write.test.ts    # one file
npx vitest run -t "conflict"          # tests matching a name
npx vite build                        # dist/index.html (single file via vite-plugin-singlefile)
npm run gen:schema                    # regen src/lib/schema/settings-meta.json from schema/claude-code-settings.schema.json
```

`tests/build.test.ts` runs a real `vite build` and asserts the output is one inlined HTML file with the `full-access` manifest from `index.html` and no remote scripts, styles or images.

## Architecture

- **Runtime bridge.** The global `claude.use("desktop" | "sample")` (`src/lib/platform/claude.ts`, types in `desktop.d.ts`) gives fs/shell/childProcess and LLM sampling. It resolves only inside the installed app; elsewhere the app shows Landing/no-access.
- **Host abstraction.** All I/O goes through the `Host` interface (`src/lib/platform/host.ts`). `desktop-host.ts` wraps the desktop API; tests use `tests/support/memory-host.ts` (in-memory fs, symlinks, canned exec results) and `fake-desktop.ts`. Never call the desktop API directly from lib code.
- **Data flow.** `scan/tracked.ts` lists tracked files per layer (`desktop | global | project-shared | project-local | managed | plugin`) → `scan/model.ts` turns them into flat `Item[]` (ids encode layer, project, file, keyPath, kind) → `checks/` produce `Finding[]` → `views/` are pure view models over items for each page.
- **App state.** `src/lib/state.svelte.ts` (`App` class, Svelte 5 runes) owns phase, host, history store, items, findings and prefs, and drives scan/check/drift. Routing is hash-based (`router.svelte.ts`, pages in `src/pages`).
- **Writes.** Every write to user files goes through `src/lib/write.ts` (`writeJsonKey`, `writeText`): re-read, conflict-check the target value, patch only that key with format-preserving stringify (`json/keypath.ts`), temp file + rename, record a history entry. Removal goes to the Trash (`host.trash`). `~/.claude.json` and `.mcp.json` MCP changes go through the `claude mcp` CLI in `actions.ts` (binary found by `platform/claude-bin.ts`). Keyed files (`Tracked.keyPaths`) are read-only as whole text.
- **History.** `history/store.ts` keeps an append-only `log.jsonl`, content-addressed blobs and a `state.json` under `~/Library/Application Support/ClaudeKit`. `drift.ts` records outside edits; `restore.ts` plans undo/restore.
- **Ask Claude.** `claude/tools.ts` exposes tools to the `sample` model and returns proposals applied as diffs the user approves. `claude/redact.ts` replaces secrets with a placeholder before anything reaches Claude and stops a proposal from setting or revealing one.
- **Checks.** Each check is a `Check` in `src/lib/checks/`, registered in the `CHECKS` array in `checks/index.ts`. A throwing check contributes nothing.

## Rules (from the PR template)

- Write user files only through the safe-write path; delete only via Trash.
- Nothing new reaches Claude without redaction.
- No remote scripts or assets, and no `{@html}` with config values or Claude output.
- Before a PR: `npm run check`, `npx vitest run`, `npx vite build`.
