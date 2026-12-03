# Artifact deploy: preview on PR, live on merge

## Intent

Shipping is manual: build, then republish `dist/index.html` by hand. Automate it:

- PR into `main` (opened, synchronize, reopened) → republish the preview artifact
  `DeK2xbVmu7RgqQmR7vXacb` (slug `66634c0f-abde-48ec-9d16-5ab151c3f774`).
- Push to `main` (a merge) → republish the live artifact `WPr38mLgzKMiyy4oZSf6kC`
  (slug `ee099aa4-b606-4b7e-9648-c282d15132fd`).

The preview republishes on every PR push. With parallel PRs, the last push wins.

## Constraint

Artifacts publish only from a session backed by a claude.ai login. They are off in
`anthropics/claude-code-action`, `claude -p`, the Agent SDK and with API keys, and
there is no public artifact API. A Claude Code cloud scheduled task (routine) is a
claude.ai session: its runs start in auto mode and may publish.

## Approaches

| | How | Trade-off |
|---|---|---|
| A | Routine with a GitHub trigger only | No YAML or secrets, but no deterministic gates |
| **B (picked)** | GitHub Actions runs check/test/build, then calls the routine's `/fire` API | Real CI on every PR; the model only publishes. Two systems, experimental API |
| C | Local skill + Claude Code hook after `gh pr create`/`merge` | Only fires from Claude Code sessions |

Ruled out: publishing from `claude-code-action` or `claude -p` in Actions.

## Design

- **Two routines, one per target.** A `/fire` token is scoped to one routine, so a
  leaked preview token cannot publish unmerged code to live. The live routine
  ignores any ref in the run text and always builds `origin/main`.
- `.github/workflows/ci.yml`: job `gates` (`npm ci`, `npm run check`,
  `npx vitest run`, `npx vite build`) on PRs into `main` and pushes to `main`.
  Job `publish` needs `gates`, skips fork PRs, serializes per target with
  `concurrency` (cancel in progress), and POSTs `sha=… pr=… ref=…` to the
  matching fire URL. JSON body built with `jq`.
- Secrets: `PREVIEW_FIRE_URL`, `PREVIEW_FIRE_TOKEN`, `LIVE_FIRE_URL`,
  `LIVE_FIRE_TOKEN`.
- `.claude/skills/publish-artifact/SKILL.md` holds the procedure (checkout, build,
  `get_artifact`, `publish_files` with `base_version`, label). Routines and manual
  runs share it, and it is versioned with the code.

## One-time setup (owner, at claude.ai/code/routines)

1. Install the Claude GitHub App on `eXodes/claudekit`.
2. Create routine **ClaudeKit preview publish**: repo `eXodes/claudekit`, Default
   environment, prompt `Run the publish-artifact skill with target preview. Run
   context follows.` Add an API trigger, generate a token, then
   `gh secret set PREVIEW_FIRE_URL` and `gh secret set PREVIEW_FIRE_TOKEN`.
3. Same for **ClaudeKit live publish** with target `live` → `LIVE_FIRE_*`.
4. Test each with **Run now** before relying on CI.

## Risks

- Routines and `/fire` are research preview. The workflow only checks for a 2xx.
- The auto-mode classifier may pause before republishing a page with the
  `desktop` capability. The run then waits for approval in its session.
- No idempotency: re-running the Actions job fires again (same build, harmless).
- Limits: 30 fires per routine per hour, 100 per account per hour. Runs use
  subscription usage.

## Left to the builder

Node version in CI (matches local 22), action versions, run-text format.
