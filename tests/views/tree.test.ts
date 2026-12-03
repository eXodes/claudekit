import { expect, it } from "vitest";
import { treeSections } from "../../src/lib/views/tree";
import type { Item } from "../../src/lib/scan/model";

const item = (project: string, name = "model"): Item => ({
  id: `${project}:${name}`, kind: "setting", name, layer: "project-shared", project, file: `${project}/.claude/settings.json`, value: 1, readonly: false,
});

it("keys project sections by path and disambiguates same-named projects", () => {
  const s = treeSections([item("/a/app"), item("/b/app")], ["/a/app", "/b/app", "/c/empty"], []);
  expect(s.map((x) => x.key)).toEqual(["project:/a/app", "project:/b/app", "project:/c/empty"]);
  expect(s.map((x) => x.label)).toEqual(["app (/a)", "app (/b)", "empty"]);
  expect(new Set(s.map((x) => x.key)).size).toBe(s.length);
});

it("shows tracked projects with no items and marks missing ones", () => {
  const s = treeSections([], ["/c/empty"], ["/d/gone"]);
  expect(s).toEqual([
    { key: "project:/c/empty", label: "empty", groups: [] },
    { key: "project:/d/gone", label: "gone", note: "Missing", groups: [] },
  ]);
});
