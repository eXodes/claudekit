import { afterEach, expect, it } from "vitest";
import { createApp, type App } from "../../src/lib/state.svelte";
import { createMemoryHost } from "../support/memory-host";
import { fakeDesktop } from "../support/fake-desktop";
import { sha256 } from "../../src/lib/history/hash";
import { APP, homeFiles } from "../fixtures/home";

const H = "/Users/exo";
const DATA = `${H}/Library/Application Support/ClaudeKit`;
const CLAUDE_MD = `${H}/.claude/CLAUDE.md`;

const apps: App[] = [];
afterEach(() => apps.splice(0).forEach((a) => a.stop()));

async function ready() {
  const host = createMemoryHost({ ...homeFiles(), [`${DATA}/prefs.json`]: JSON.stringify({ projects: [APP] }) });
  const a = createApp();
  apps.push(a);
  await a.boot(fakeDesktop(host).desktop);
  return { a, host };
}

it("restores an edit through the app: file reverts, a restore entry is added, state refreshes", async () => {
  const { a, host } = await ready();
  const before = host.files.get(CLAUDE_MD)!;
  const saved = await a.saveText(CLAUDE_MD, "# Changed\n", await sha256(before));
  expect(saved.ok).toBe(true);

  const all = await a.store.entries();
  const baseline = all[all.length - 1];
  expect(baseline.source).toBe("baseline");

  const plan = await a.planRestore(baseline.id, { path: CLAUDE_MD });
  expect(plan.changes).toHaveLength(1);
  expect(await a.currentText(plan.changes[0])).toBe("# Changed\n");

  const r = await a.restore(plan);
  expect(r.ok).toBe(true);
  expect(host.files.get(CLAUDE_MD)).toBe(before);
  const after = await a.store.entries();
  expect(after[0].source).toBe("restore");
  expect(after).toHaveLength(all.length + 1);
  expect(a.items.find((i) => i.file === CLAUDE_MD)?.value).toContain("Global rules");

  expect((await a.planRestore(baseline.id, { path: CLAUDE_MD })).changes).toEqual([]);
});

it("a stale plan fails with a conflict and still refreshes", async () => {
  const { a, host } = await ready();
  const baseline = (await a.store.entries()).at(-1)!;
  await a.saveText(CLAUDE_MD, "# One\n", await sha256(host.files.get(CLAUDE_MD)!));
  const plan = await a.planRestore(baseline.id, { path: CLAUDE_MD });
  host.files.set(CLAUDE_MD, "# Two, outside\n");
  const r = await a.restore(plan);
  expect(r.ok).toBe(false);
  expect(host.files.get(CLAUDE_MD)).toBe("# Two, outside\n");
});
