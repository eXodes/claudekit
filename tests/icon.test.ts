import { expect, test } from "vitest";
import { iconSvg } from "../src/lib/icon";

test("icon svg draws the tile and three layers", () => {
  const svg = iconSvg();
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 256 256">/);
  expect(svg.match(/<rect /g)).toHaveLength(4);
  expect(svg).toContain('stop-color="#d9774f"');
});
