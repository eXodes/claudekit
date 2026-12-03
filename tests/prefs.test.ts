import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, loadPrefs, savePrefs, type Prefs } from "../src/lib/prefs";
import { createMemoryHost } from "./support/memory-host";

const A = "/Users/exo/Library/Application Support/ClaudeKit";
const F = `${A}/prefs.json`;

describe("prefs", () => {
  it("missing file gives defaults", async () => {
    expect(await loadPrefs(createMemoryHost(), A)).toEqual(DEFAULT_PREFS);
  });

  it("partial file merges over defaults", async () => {
    const h = createMemoryHost({ [F]: JSON.stringify({ projects: ["/a", "/a", 3, "/b"], driftMs: 5000, claude: { modelTier: "quick" } }) });
    expect(await loadPrefs(h, A)).toEqual({ ...DEFAULT_PREFS, projects: ["/a", "/b"], driftMs: 5000, claude: { modelTier: "quick" } });
    const home = createMemoryHost({ [F]: JSON.stringify({ projects: ["/Users/exo", "~", "/Users/exo/", "/a"] }) });
    expect((await loadPrefs(home, A)).projects).toEqual(["/a"]);
  });

  it("wrong-typed fields fall back, unknown dropped", async () => {
    const h = createMemoryHost({
      [F]: JSON.stringify({ driftMs: 100, includeDesktop: "no", disabledChecks: "x", retention: { maxAgeDays: "7", maxEntries: 50 }, claude: { modelTier: "huge", effort: "max", model: 5 }, extra: 1 }),
    });
    expect(await loadPrefs(h, A)).toEqual({ ...DEFAULT_PREFS, retention: { maxEntries: 50 } });
  });

  it("corrupt or non-object file gives defaults", async () => {
    expect(await loadPrefs(createMemoryHost({ [F]: "{nope" }), A)).toEqual(DEFAULT_PREFS);
    expect(await loadPrefs(createMemoryHost({ [F]: "[1]" }), A)).toEqual(DEFAULT_PREFS);
  });

  it("save then load round-trips atomically", async () => {
    const h = createMemoryHost();
    const p: Prefs = {
      claude: { modelTier: "complex", model: "m", effort: "high" },
      projects: ["/x"], includeDesktop: false, disabledChecks: ["c"], driftMs: 2000,
      retention: { maxAgeDays: 30, maxEntries: 10 }, redactPatterns: ["sk-.*"],
    };
    await savePrefs(h, A, p);
    expect([...h.files.keys()]).toEqual([F]);
    expect(h.files.get(F)).toBe(JSON.stringify(p, null, 2) + "\n");
    expect(await loadPrefs(h, A)).toEqual(p);
  });

  it("list fields never alias the defaults", async () => {
    const p = await loadPrefs(createMemoryHost({ [F]: JSON.stringify({ driftMs: 5000 }) }), A);
    for (const k of ["projects", "disabledChecks", "redactPatterns"] as const) {
      expect(p[k]).not.toBe(DEFAULT_PREFS[k]);
      p[k].push("x");
      expect(DEFAULT_PREFS[k]).toEqual([]);
    }
  });

  it("drops redact patterns that are not valid regular expressions", async () => {
    const h = createMemoryHost({ [F]: JSON.stringify({ redactPatterns: ["ok_.*", "(", "[a-", "pin"] }) });
    expect((await loadPrefs(h, A)).redactPatterns).toEqual(["ok_.*", "pin"]);
  });
});
