import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, type App } from "../../src/lib/state.svelte";
import { HistoryStore } from "../../src/lib/history/store";
import { createMemoryHost } from "../support/memory-host";
import { fakeDesktop, type FakeOpts } from "../support/fake-desktop";
import { APP, homeFiles } from "../fixtures/home";

const DATA = "/Users/exo/Library/Application Support/ClaudeKit";
let a: App;
const apps: App[] = [];
const setup = (opts: FakeOpts) => {
  const f = fakeDesktop(createMemoryHost({ ...homeFiles(), [`${DATA}/prefs.json`]: JSON.stringify({ projects: [APP] }) }), opts);
  a = createApp();
  apps.push(a);
  return f;
};
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  apps.splice(0).forEach((x) => x.stop());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("re-checks access while it reads unavailable and boots once granted", async () => {
  const opts: FakeOpts = { access: "unavailable" };
  const f = setup(opts);
  await a.boot(f.desktop);
  expect(a.phase).toBe("no-access");
  expect(a.watching).toBe(true);
  opts.access = "granted";
  await vi.advanceTimersByTimeAsync(2500);
  await vi.waitFor(() => expect(a.phase).toBe("ready"));
  expect(a.watching).toBe(false);
});

it("retries after a transient EPERM while access is granted", async () => {
  const f = setup({ failHomedir: 1 });
  await a.boot(f.desktop);
  expect(a.phase).toBe("no-access");
  expect(a.refused).toBe(true);
  await vi.advanceTimersByTimeAsync(2500);
  await vi.waitFor(() => expect(a.phase).toBe("ready"));
});

it("stops re-checking after the cap and never polls when denied", async () => {
  const f = setup({ access: "unavailable" });
  await a.boot(f.desktop);
  await vi.advanceTimersByTimeAsync(125_000);
  expect(a.watching).toBe(false);
  const g = setup({ access: "denied" });
  await a.boot(g.desktop);
  expect(a.watching).toBe(false);
});

it("only opens permissions for denied and requests for prompt", async () => {
  const f = setup({ access: "unavailable" });
  await a.boot(f.desktop);
  await a.grantAccess();
  expect(f.calls.manage).toBe(0);
  const g = setup({ access: "denied" });
  await a.boot(g.desktop);
  await a.grantAccess();
  expect(g.calls.manage).toBe(1);
});

it("runs one boot for concurrent requests", async () => {
  const open = vi.spyOn(HistoryStore, "open");
  const opts: FakeOpts = { access: "denied" };
  const f = setup(opts);
  await a.boot(f.desktop);
  opts.access = "granted";
  await Promise.all([a.grantAccess(), a.grantAccess(), a.boot(f.desktop)]);
  expect(a.phase).toBe("ready");
  expect(open).toHaveBeenCalledTimes(1);
});

it("retries window options once after a failure, then never again", async () => {
  const f = setup({ access: "denied", failSetOptions: 5 });
  await a.boot(f.desktop);
  await a.boot(f.desktop);
  await a.boot(f.desktop);
  expect(f.calls.setOptions).toHaveLength(2);
  const g = setup({ access: "denied", failSetOptions: 1 });
  await a.boot(g.desktop);
  await a.boot(g.desktop);
  await a.boot(g.desktop);
  expect(g.calls.setOptions).toHaveLength(2);
  expect(a.unavailable["Window style"]).toBeUndefined();
});
