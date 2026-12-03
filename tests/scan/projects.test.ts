import { describe, expect, it } from "vitest";
import { suggestProjects } from "../../src/lib/scan/projects";
import { createMemoryHost } from "../support/memory-host";
import { APP, GONE, homeFiles } from "../fixtures/home";

describe("suggestProjects", () => {
  it("lists projects from ~/.claude.json and marks removed folders", async () => {
    expect(await suggestProjects(createMemoryHost(homeFiles()))).toEqual([
      { path: APP, exists: true },
      { path: GONE, exists: false },
    ]);
  });

  it("returns [] when ~/.claude.json is missing or invalid", async () => {
    expect(await suggestProjects(createMemoryHost({}))).toEqual([]);
    expect(await suggestProjects(createMemoryHost({ "/Users/exo/.claude.json": "{" }))).toEqual([]);
    expect(await suggestProjects(createMemoryHost({ "/Users/exo/.claude.json": "{}" }))).toEqual([]);
  });
});
