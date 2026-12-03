import { expect, it } from "vitest";
import { href, parse } from "../../src/lib/router.svelte";

it("parses pages and params from the hash", () => {
  expect(parse("")).toEqual({ page: "home" });
  expect(parse("#/nope")).toEqual({ page: "home" });
  expect(parse("#/map")).toEqual({ page: "map" });
  expect(parse(href("timeline", "/Users/exo/.claude/settings.json"))).toEqual({ page: "timeline", param: "/Users/exo/.claude/settings.json" });
  expect(parse("#/home/%E0%A4%A")).toEqual({ page: "home", param: "%E0%A4%A" });
});
