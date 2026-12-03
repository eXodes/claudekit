import { describe, expect, it } from "vitest";
import { isHome, suggestProjects } from "../../src/lib/scan/projects";
import { createMemoryHost } from "../support/memory-host";
import { APP, GONE, homeFiles } from "../fixtures/home";

describe("suggestProjects", () => {
  it("lists projects from ~/.claude.json and marks removed folders", async () => {
    expect(await suggestProjects(createMemoryHost(homeFiles()))).toEqual([
      { path: APP, exists: true },
      { path: GONE, exists: false },
    ]);
  });

  it("skips the home directory itself", async () => {
    const H = "/Users/exo";
    const cj = JSON.stringify({ projects: { [H]: {}, [`${H}/`]: {}, "~": {}, "~/": {}, [APP]: {} } });
    expect(await suggestProjects(createMemoryHost({ ...homeFiles(), [`${H}/.claude.json`]: cj }))).toEqual([{ path: APP, exists: true }]);
    expect(isHome(H, " ~/ ")).toBe(true);
    expect(isHome(H, `${H}//`)).toBe(true);
    expect(isHome(H, `${H}/work`)).toBe(false);
    expect(isHome(H, "/Users")).toBe(false);
  });

  it("returns [] when ~/.claude.json is missing or invalid", async () => {
    expect(await suggestProjects(createMemoryHost({}))).toEqual([]);
    expect(await suggestProjects(createMemoryHost({ "/Users/exo/.claude.json": "{" }))).toEqual([]);
    expect(await suggestProjects(createMemoryHost({ "/Users/exo/.claude.json": "{}" }))).toEqual([]);
  });
});
