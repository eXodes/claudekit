import { afterEach, describe, expect, it } from "vitest";
import { canEdit, createApp, WINDOW_OPTIONS, type App } from "../../src/lib/state.svelte";
import { availableActions } from "../../src/lib/actions";
import { createMemoryHost, type MemoryHost } from "../support/memory-host";
import { fakeDesktop } from "../support/fake-desktop";
import { APP, homeFiles } from "../fixtures/home";

const H = "/Users/exo";
const DATA = `${H}/Library/Application Support/ClaudeKit`;
const LOG = `${DATA}/history/log.jsonl`;
const CJ = `${H}/.claude.json`;

const entries = (host: MemoryHost) =>
  (host.files.get(LOG) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { source: string });
const withPrefs = (prefs: object = { projects: [APP] }) =>
  createMemoryHost({ ...homeFiles(), [`${DATA}/prefs.json`]: JSON.stringify(prefs) });

const apps: App[] = [];
const make = () => {
  const a = createApp();
  apps.push(a);
  return a;
};
afterEach(() => apps.splice(0).forEach((a) => a.stop()));

describe("boot", () => {
  it("produces items, findings and exactly one baseline; a second boot adds none", async () => {
    const host = withPrefs();
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    expect(a.phase).toBe("ready");
    expect(a.items.length).toBeGreaterThan(0);
    expect(a.items.some((i) => i.project === APP)).toBe(true);
    expect(a.findings.length).toBeGreaterThan(0);
    expect(entries(host).filter((e) => e.source === "baseline")).toHaveLength(1);

    await make().boot(fakeDesktop(host).desktop);
    expect(entries(host).filter((e) => e.source === "baseline")).toHaveLength(1);
  });

  it("sets window options once with the constant object and sets the icon", async () => {
    const host = withPrefs();
    const f = fakeDesktop(host);
    await make().boot(f.desktop);
    expect(f.calls.setOptions).toEqual([WINDOW_OPTIONS]);
    expect(WINDOW_OPTIONS).toEqual({ titleBarStyle: "hiddenInset", dragHeight: 36, width: 1200, height: 780, minWidth: 900, minHeight: 600 });
  });

  it("stops at the full access screen when access is not granted", async () => {
    const host = withPrefs();
    const a = make();
    await a.boot(fakeDesktop(host, { access: "denied" }).desktop);
    expect(a.phase).toBe("no-access");
    expect(a.items).toEqual([]);
  });

  it("onboards when no projects are tracked and saves the choice", async () => {
    const host = createMemoryHost(homeFiles());
    const a = make();
    const booting = a.boot(fakeDesktop(host).desktop);
    await expect.poll(() => a.phase).toBe("onboarding");
    expect(a.suggestions).toContainEqual({ path: APP, exists: true });
    await a.finishOnboarding([APP]);
    await booting;
    expect(a.phase).toBe("ready");
    expect(JSON.parse(host.files.get(`${DATA}/prefs.json`)!).projects).toEqual([APP]);
    expect(entries(host).filter((e) => e.source === "baseline")).toHaveLength(1);
  });

  it("merges disabled desktop servers into the items", async () => {
    const host = withPrefs();
    host.files.set(`${DATA}/desktop-mcp-disabled.json`, JSON.stringify({ old: { command: "x" } }));
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    expect(a.items.find((i) => i.name === "old" && i.layer === "desktop")?.disabled).toBe(true);
  });

  it("records a change made while closed during the next boot", async () => {
    const host = withPrefs();
    await make().boot(fakeDesktop(host).desktop);
    host.files.set(`${APP}/CLAUDE.md`, "# changed while closed\n");
    await make().boot(fakeDesktop(host).desktop);
    const drift = entries(host).filter((e) => e.source === "drift") as unknown as { files: { path: string }[] }[];
    expect(drift).toHaveLength(1);
    expect(drift[0].files.map((f) => f.path)).toEqual([`${APP}/CLAUDE.md`]);
  });

  it("prunes history on boot only when a retention limit is set", async () => {
    const host = withPrefs({ projects: [APP], retention: { maxEntries: 1 } });
    await make().boot(fakeDesktop(host).desktop);
    host.files.set(`${APP}/CLAUDE.md`, "# changed\n");
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    expect(entries(host).length).toBe(2);
    await make().boot(fakeDesktop(host).desktop);
    expect(entries(host).length).toBe(1);
  });
});

describe("writes through the app ctx", () => {
  it("wires keyedUnits so a ~/.claude.json key write stores no whole-file blob", async () => {
    const host = withPrefs();
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    const item = a.items.find((i) => i.file === CJ && i.kind === "mcp" && i.layer === "global")!;
    const r = await a.saveKey(item, { type: "http", url: "https://changed.example/mcp" }, item.value);
    expect(r.ok).toBe(true);
    const blobs = [...host.files].filter(([k]) => k.startsWith(`${DATA}/history/blobs/`)).map(([, v]) => v);
    expect(blobs.some((b) => b.includes("changed.example"))).toBe(true);
    expect(blobs.some((b) => b.includes("secret@example.com") || b.includes("numStartups"))).toBe(false);
  });

  it("rejects a whole-file write to a keyed file", async () => {
    const host = withPrefs();
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    const r = await a.saveText(CJ, "{}", null);
    expect(r.ok).toBe(false);
  });
});

describe("drift", () => {
  it("runs one detectDrift for two overlapping ticks", async () => {
    const host = withPrefs();
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    host.files.set(`${APP}/CLAUDE.md`, "# changed\n");
    await Promise.all([a.tick(), a.tick()]);
    expect(entries(host).filter((e) => e.source === "drift")).toHaveLength(1);
  });

  it("does not tick while a user write is in progress", async () => {
    const host = withPrefs();
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    const item = a.items.find((i) => i.file === `${APP}/CLAUDE.md`)!;
    const { sha256 } = await import("../../src/lib/history/hash");
    const saving = a.saveText(item.file, "# edited\n", await sha256(item.value as string));
    await a.tick();
    expect((await saving).ok).toBe(true);
    const es = entries(host);
    expect(es.filter((e) => e.source === "drift")).toHaveLength(0);
    expect(es.filter((e) => e.source === "editor")).toHaveLength(1);
  });
});

describe("claude CLI", () => {
  it("a timed-out command fails and releases the app lock", async () => {
    const host = withPrefs();
    const a = make();
    const { desktop } = fakeDesktop(host);
    await a.boot(desktop);
    const opts: unknown[] = [];
    desktop.childProcess.exec = async (c, o) => (
      opts.push(o), c.includes("command -v") ? { stdout: "/usr/local/bin/claude\n", stderr: "", code: 0, signal: null, truncated: false } : { stdout: "", stderr: "", code: null, signal: "SIGTERM", truncated: false }
    );
    const item = a.items.find((i) => i.kind === "plugin" && i.name === "fmt@acme" && i.layer === "global")!;
    expect(await a.act(item, "disable")).toEqual({ ok: false, reason: "io", message: "The claude command timed out" });
    expect(opts.at(-1)).toEqual({ timeout: 120000 });
    await a.refresh();
    expect(a.phase).toBe("ready");
  });
});

describe("inspector actions per kind", () => {
  it("offers Edit only for user-owned settings, hooks, memory, agents and commands", async () => {
    const host = withPrefs();
    host.files.set(`${DATA}/desktop-mcp-disabled.json`, JSON.stringify({ old: { command: "x" } }));
    const a = make();
    await a.boot(fakeDesktop(host).desktop);
    const editable = new Set(["setting", "hook", "memory", "agent", "command"]);
    for (const i of a.items) {
      const own = !i.readonly && !i.disabled && !i.fromPlugin;
      expect(canEdit(i), `${i.kind} ${i.name}`).toBe(own && editable.has(i.kind));
    }
    const pick = (f: (i: (typeof a.items)[number]) => boolean) => a.items.find(f)!;
    for (const i of [
      pick((i) => i.kind === "plugin" && !i.readonly),
      pick((i) => i.kind === "skill" && i.layer === "global"),
      pick((i) => i.kind === "mcp" && i.layer === "desktop" && !i.disabled),
      pick((i) => i.kind === "mcp" && i.disabled === true),
      pick((i) => i.kind === "extension"),
    ]) {
      expect(canEdit(i), `${i.kind} ${i.name}`).toBe(false);
    }
    expect(availableActions(pick((i) => i.kind === "mcp" && i.layer === "desktop" && !i.disabled)).length).toBeGreaterThan(0);
    for (const i of [
      pick((i) => i.kind === "setting" && i.name === "model" && i.layer === "global"),
      pick((i) => i.kind === "hook" && i.layer === "global"),
      pick((i) => i.kind === "memory" && i.layer === "global"),
      pick((i) => i.kind === "agent" && i.layer === "global"),
      pick((i) => i.kind === "command" && i.layer === "global"),
    ]) {
      expect(canEdit(i), `${i.kind} ${i.name}`).toBe(true);
    }
  });
});
