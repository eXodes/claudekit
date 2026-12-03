import { expect, it, vi } from "vitest";
import * as drift from "../../src/lib/history/drift";
import { createApp } from "../../src/lib/state.svelte";
import { createMemoryHost } from "../support/memory-host";
import { fakeDesktop } from "../support/fake-desktop";
import { APP, homeFiles } from "../fixtures/home";

vi.mock("../../src/lib/history/drift", async (orig) => {
  const m = await orig<typeof drift>();
  return { ...m, detectDrift: vi.fn(m.detectDrift) };
});

it("skips a tick while the previous one is still running", async () => {
  const host = createMemoryHost({ ...homeFiles(), [`/Users/exo/Library/Application Support/ClaudeKit/prefs.json`]: JSON.stringify({ projects: [APP] }) });
  const a = createApp();
  await a.boot(fakeDesktop(host).desktop);
  a.stop();
  vi.mocked(drift.detectDrift).mockClear();
  await Promise.all([a.tick(), a.tick(), a.tick()]);
  expect(drift.detectDrift).toHaveBeenCalledTimes(1);
  await a.tick();
  expect(drift.detectDrift).toHaveBeenCalledTimes(2);
});

it("skips launch drift when the baseline failed", async () => {
  const host = createMemoryHost({ ...homeFiles(), [`/Users/exo/Library/Application Support/ClaudeKit/prefs.json`]: JSON.stringify({ projects: [APP] }) });
  vi.mocked(drift.detectDrift).mockClear();
  vi.spyOn(drift, "ensureBaseline").mockRejectedValueOnce(new Error("EIO: disk"));
  const a = createApp();
  await a.boot(fakeDesktop(host).desktop);
  a.stop();
  expect(a.phase).toBe("ready");
  expect(a.unavailable["History baseline"]).toBe("EIO: disk");
  expect(drift.detectDrift).not.toHaveBeenCalled();
});
