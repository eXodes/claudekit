import { afterEach, expect, it, vi } from "vitest";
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

it("a project added after baseline is baselined, so undo and restore-to-before leave it alone", async () => {
  const OTHER = "/Users/exo/other/app";
  const OTHER_MD = `${OTHER}/CLAUDE.md`;
  const host = createMemoryHost({ ...homeFiles(), [OTHER_MD]: "# other\n", [`${DATA}/prefs.json`]: JSON.stringify({ projects: [APP] }) });
  const a = createApp();
  apps.push(a);
  await a.boot(fakeDesktop(host).desktop);
  await a.setTracking([APP, OTHER], true);

  const log = await a.store.entries();
  expect(log[0]).toMatchObject({ source: "baseline", note: "Started tracking ~/other/app" });
  expect(log.some((e) => e.source === "drift")).toBe(false);

  const undo = await a.planUndo(log[0].id);
  expect(undo.changes).toEqual([]);
  expect(undo.skipped.map((s) => s.path)).toContain(OTHER_MD);
  const back = await a.planRestore(log[1].id, "all");
  expect(back.changes).toEqual([]);
  expect(back.skipped.map((s) => s.path)).toContain(OTHER_MD);
  expect(host.files.get(OTHER_MD)).toBe("# other\n");
  expect(host.trashed).toEqual([]);
  expect(JSON.parse(host.files.get(`${DATA}/prefs.json`)!).projects).toEqual([APP, OTHER]);
});

const OTHER = "/Users/exo/other/app";
const OTHER_MD = `${OTHER}/CLAUDE.md`;
const CJ = `${H}/.claude.json`;
const withOther = (extra: Record<string, string> = {}) => {
  const files = homeFiles();
  const cj = JSON.parse(files[CJ]);
  cj.projects[OTHER] = { mcpServers: { srv: { command: "x" } } };
  return createMemoryHost({ ...files, [CJ]: JSON.stringify(cj), [OTHER_MD]: "# other\n", [`${DATA}/prefs.json`]: JSON.stringify({ projects: [APP] }), ...extra });
};

it("keyed ~/.claude.json units of a newly tracked project are baselined, so undo removes nothing", async () => {
  const host = withOther();
  const a = createApp();
  apps.push(a);
  await a.boot(fakeDesktop(host).desktop);
  await a.setTracking([APP, OTHER], true);

  const log = await a.store.entries();
  expect(log.some((e) => e.source === "drift")).toBe(false);
  const keyed = log[0].files.find((f) => f.keyPath?.join(".") === `projects.${OTHER}.mcpServers`);
  expect(keyed).toBeDefined();
  const back = await a.planRestore(log[1].id, "all");
  expect(back.changes).toEqual([]);
  expect(back.skipped.map((s) => s.keyPath?.join("."))).toContain(`projects.${OTHER}.mcpServers`);
  expect(JSON.parse(host.files.get(CJ)!).projects[OTHER].mcpServers.srv).toBeDefined();
});

it("boot with prefs listing an unseen project baselines it before drift", async () => {
  const host = withOther();
  const first = createApp();
  apps.push(first);
  await first.boot(fakeDesktop(host).desktop);
  host.files.set(`${DATA}/prefs.json`, JSON.stringify({ projects: [APP, OTHER] }));

  const second = createApp();
  apps.push(second);
  await second.boot(fakeDesktop(host).desktop);
  const log = await second.store.entries();
  expect(log[0]).toMatchObject({ source: "baseline", note: "Started tracking ~/other/app" });
  expect(log.some((e) => e.source === "drift")).toBe(false);
});

it("a failing baseline skips drift for that round and reports the error", async () => {
  const host = withOther();
  const a = createApp();
  apps.push(a);
  await a.boot(fakeDesktop(host).desktop);
  const count = (await a.store.entries()).length;
  host.files.set(CLAUDE_MD, "# edited outside\n");
  const spy = vi.spyOn(a.store, "put").mockRejectedValueOnce(new Error("disk full"));
  await a.setTracking([APP, OTHER], true);
  spy.mockRestore();
  expect(a.unavailable["History baseline"]).toContain("disk full");
  expect(await a.store.entries()).toHaveLength(count);
});

it("after a project is untracked, restoring everything leaves its files alone", async () => {
  const host = withOther();
  const a = createApp();
  apps.push(a);
  await a.boot(fakeDesktop(host).desktop);
  await a.setTracking([APP, OTHER], true);
  const point = (await a.store.entries())[0];
  await a.saveText(OTHER_MD, "# edited\n", await sha256("# other\n"));
  await a.setTracking([APP], true);
  const plan = await a.planRestore(point.id, "all");
  expect(plan.changes).toEqual([]);
  expect(plan.skipped).toContainEqual({ path: OTHER_MD, reason: "no longer tracked" });
  expect(host.files.get(OTHER_MD)).toBe("# edited\n");
});
