## Summary

<!-- What changes and why, in a few lines. -->

## Changes

-

## Safety

<!-- ClaudeKit edits real Claude config. Tick what applies, explain anything unchecked. -->

- [ ] User files are only written through the safe-write path (validated, conflict-checked, temp + rename, history entry)
- [ ] User files are only deleted via the Trash
- [ ] Nothing new reaches the built-in Claude without redaction
- [ ] No remote scripts or `{@html}` with config values or Claude output

## Testing

- [ ] `npm run check`
- [ ] `npx vitest run`
- [ ] `npx vite build`
- [ ] Checked in the installed app on macOS (describe what you tried)

## Notes

<!-- Follow-ups, known gaps, screenshots. -->
