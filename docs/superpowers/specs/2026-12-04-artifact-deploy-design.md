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
| A (picked) | Cloud task with a GitHub trigger that waits for CI's `gates` check run | No secrets; CI stays the single gate. Each run idles while CI finishes |
| B (first pick, blocked) | GitHub Actions runs check/test/build, then calls the task's `/fire` API | Real gate before publish, but generating an API token returns 403 `permission_error` on this account |
| C | Local skill + Claude Code hook after `gh pr create`/`merge` | Only fires from Claude Code sessions |

Ruled out: publishing from `claude-code-action` or `claude -p` in Actions.

## Design

- **Two cloud tasks, one per target**, both on `eXodes/claudekit`, Default
  environment, no connectors:
  - **ClaudeKit preview publish** (`trig_017GCb6RTrvjAQTJx75rT3B7`): GitHub
    trigger on `pull_request` opened, synchronize, reopened (draft too), filter
    base branch = `main`. Checks out the PR head sha from the event.
  - **ClaudeKit live publish** (`trig_011Pzda3Zfxkn8RoB9H1KLTK`): GitHub trigger
    on `push`, filter branch = `main`. Always builds `origin/main`, never a sha
    from the event.
- `.claude/skills/publish-artifact/SKILL.md` holds the procedure: checkout, wait
  for the `gates` check run on that commit (polled with `gh api
  repos/eXodes/claudekit/commits/<sha>/check-runs?check_name=gates`, every 30 s, up
  to 30 min), build, `get_artifact`, `publish_files` with `base_version`, label.
  Any conclusion other than `success`, or a timeout, stops the run. `gh pr checks`
  is not used: the cloud GitHub proxy rejects GraphQL, and it authenticates
  `gh api` itself, so no token or extra environment is needed. Tasks and manual runs share it, and
  it is versioned with the code. The preview task reads it from `origin/main`,
  never from the PR checkout, so a PR can't rewrite its own publish rules (slug,
  gates wait). Its prompt also pins the preview slug. The PR sha is checked out
  only for the build.
- `.github/workflows/ci.yml` job `gates` (`npm ci`, `npm run check`,
  `npx vitest run`, `npx vite build`) runs on PRs into `main` and pushes to `main`.
  Its check run is the publish gate, so the job name must stay `gates`.

## Setup

Done: the Claude GitHub App is installed on the repo, and both tasks and triggers
exist at claude.ai/code/routines.

## Risks

- Cloud scheduled tasks are research preview.
- Renaming the `gates` job breaks publishing: every run times out after 30 minutes.
- The auto-mode classifier may pause before republishing a page with the
  `desktop` capability. The run then waits for approval in its session.
- Pushes in quick succession start parallel runs; the last publish wins, and a
  `base_version` conflict makes a run re-read and retry once.
- GitHub events have per-task and per-account hourly caps. Runs use subscription
  usage.
- The tasks' `allowed_tools` has no artifact tool listed; the first run confirms
  whether publishing works.

## Left to the builder

Node version in CI (matches local 22), action versions.
