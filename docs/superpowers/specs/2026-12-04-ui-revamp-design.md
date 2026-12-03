# ClaudeKit UI revamp — design

Date: 2026-12-04 · Status: draft, awaiting approval

## Intent

ClaudeKit v1 is functionally complete but reads as a developer tool. The owner wants a full UX and visual pass that fixes three things at once:

1. **It looks unfinished.** Flat hierarchy, no spacing or type scale, borders on everything.
2. **What matters is buried.** Errors show only as a sidebar count and tree dots. The Home pane is empty until you pick an item. Effective winners are double-encoded.
3. **Pages feel disconnected.** No way to jump to an item or page from anywhere.

Success: on launch you see the health of your config, problems first. Every page shares one visual system. Any item is two keystrokes away.

## Goals

- One design system (tokens + a few shared classes) used by every page and component.
- Home shows a health overview when nothing is selected.
- Clear primary action and problem-first ordering in the Inspector.
- ⌘K quick open for items and pages.
- Light and dark mode both pass WCAG AA for text.

## Non-goals

- New pages, new checks, or new write actions.
- Changing routing, scan, history, write or redaction logic.
- Custom fonts, illustrations or animation beyond simple hover/focus transitions.
- Fuzzy search ranking.

## Anti-goals (failure even if it works)

- Any new npm dependency.
- Any remote script, style, font or image (`tests/build.test.ts` must still pass).
- `{@html}` with config values or Claude output.
- A wrapper component around a native element just to style it.
- Per-file copies of shared styles creeping back in.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **Global CSS tokens** in one `src/app.css` with shared classes | Fewest files, no deps, native elements stay native. Shared classes are global, not scoped. | **Picked by owner** |
| Svelte primitives (`Button`, `Badge`, `Callout`, …) | Scoped and typed, but ~6 wrappers around native elements | Rejected: abstraction for its own sake |
| Tailwind v4 | Fast iteration, but adds a dependency and a build plugin, and makes markup noisy | Rejected: new dep |

## Decisions

### Personality: Warm Claude (owner)

Keep the cream and terracotta palette, but refine it into ramps. Use 8px radius for panels and 6px for controls, and give everything more room.

### Tokens (`src/app.css`)

- **Color ramps:** warm grey `--grey-50…900` (hue ≈ 40–45, saturation tapering at the ends) and terracotta `--accent-100…700`.
- **Semantic aliases:** `--bg --panel --side --line --text --text-2 --text-3 --accent --err --warn --ok`, plus tinted backgrounds `--sel --err-bg --warn-bg --ok-bg` and the diff colors `--add --del`. Dark mode remaps only the aliases.
- **Spacing:** `--s1…--s8` = 4, 8, 12, 16, 24, 32, 48, 64 px.
- **Type:** `--t-xs 11px`, `--t-sm 12px`, `--t-md 13px` (base), `--t-lg 15px`, `--t-xl 20px`. Weights 400/500/600 only. Mono stack in `--mono`.
- **Radius:** `--r-sm 6px`, `--r-md 8px`. **Shadow:** one two-part `--shadow-1` (ambient plus direct) for dialogs, popovers and hovered cards.

### Shared classes

`.page`, `.page-head`, `.muted`, `.faint`, `.badge` (`.err .warn .accent`), `.callout` (`.err .warn .ok`; 3px left accent border on a tinted background, replacing bordered message boxes), `.link-btn`, `button.primary`, `button.danger`, plus the `select`, `input`, `textarea`, `code` and `pre` defaults.

### Home overview (owner)

When nothing is selected, the right pane shows:

- A headline count ("3 errors · 5 warnings") or an "All clear" empty state.
- Findings grouped by check, errors first. Each row shows the item name (linking to the item), the message, and a faint file path.
- "Recent changes": the last 5 Timeline entries, plus a link to the full Timeline.

### Builder's calls (stated, correctable)

- **Sidebar:** 200px wide, with a 16px inline SVG icon per link (one `Icon.svelte`, `currentColor`). The active link uses an accent tint with no weight change. The Home badge shows the error count in red, or the warning count in amber when there are no errors. A faint ⌘K hint sits at the bottom.
- **Tree:** section headers are small uppercase muted labels. Group headers are medium weight in secondary text. Rows are 28px tall with a faint, right-aligned count.
- **Inspector:**
  - The title is 20px semibold, and the meta line shows badges.
  - Findings appear as callouts above the metadata.
  - Edit is the primary button. Remove is a danger button, pushed right. History and Ask Claude are quiet link buttons.
  - The value `pre` has no border.
- **Effective:** drop the "wins" badge. The winning cell gets the tint and 600 weight. Overridden cells use `--text-3`.
- **Timeline:** borderless panel cards that get `--shadow-1` on hover. The source shows as a badge, and the chevron uses an icon.
- **Map:** shared page header, with node strokes taken from the ramps.
- **Ask:** the user bubble is `--accent-100`, and the composer is a raised card.
- **⌘K quick open:** a native `<dialog>` with `showModal()`. It matches page names and item name/file by case-insensitive substring, shows the top 30, and supports ↑/↓/Enter. Esc closes it natively.

### New pure helpers (tested)

- `src/lib/views/overview.ts`: `overview(findings, items)` returns the counts and groups shown on Home.
- `src/lib/views/quickopen.ts`: `quickResults(items, query)` returns the ranked page and item results.

## Constraints

- The app is a Svelte 5 single file, inlined by `vite-plugin-singlefile`. It runs as an installed artifact app.
- `npm run check` must report 0 errors and 0 warnings. `npx vitest run` and `npx vite build` must both pass.
- Existing view helpers are reused: `relativeTime`, `shortPath`, `sourceLabel`, `baseName`, `truncate`, `href` and `go`.

## Left to the builder

- Exact ramp hex values, provided the contrast targets hold: `--text-2` ≥ 4.5:1 and `--text-3` ≥ 3:1 on `--bg` and `--panel`, in both schemes.
- Icon path shapes.
- Minor spacing choices within the scale.
