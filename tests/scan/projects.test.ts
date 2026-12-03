import { describe, expect, it } from "vitest";
import { isHome, projectFiles, suggestProjects } from "../../src/lib/scan/projects";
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

describe("projectFiles", () => {
  const R = "/work/p";
  const memory = (files: { path: string }[]) => files.map((f) => f.path).filter((p) => p.endsWith("CLAUDE.md") && p !== `${R}/CLAUDE.md` && p !== `${R}/.claude/CLAUDE.md`).sort();

  it("honors **/ and ? in .gitignore", async () => {
    const host = createMemoryHost({
      [`${R}/.gitignore`]: "**/target\n?.tmp/\n",
      [`${R}/target/CLAUDE.md`]: "x",
      [`${R}/a/b/target/CLAUDE.md`]: "x",
      [`${R}/x.tmp/CLAUDE.md`]: "x",
      [`${R}/a/CLAUDE.md`]: "x",
    });
    expect(memory(await projectFiles(host, R))).toEqual([`${R}/a/CLAUDE.md`]);
  });

  it("reuses the last walk when rescan is false", async () => {
    const host = createMemoryHost({ [`${R}/a/CLAUDE.md`]: "x" });
    const first = await projectFiles(host, R);
    host.files.set(`${R}/b/CLAUDE.md`, "x");
    expect(await projectFiles(host, R, false)).toBe(first);
    expect(memory(await projectFiles(host, R))).toEqual([`${R}/a/CLAUDE.md`, `${R}/b/CLAUDE.md`]);
  });
});
