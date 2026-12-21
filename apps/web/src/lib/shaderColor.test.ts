import assert from "node:assert/strict";
import { test } from "node:test";
import { rgbHex } from "./shaderColor.ts";

const value = (text: string) => Number.parseInt(text.slice(1), 16);

test("rgbHex is a seven character string whose channels read back, rounded and clamped", () => {
  assert.equal(rgbHex(0, 15, 255).length, 7);
  assert.equal(value(rgbHex(0, 15, 255)), 15 * 256 + 255);
  assert.equal(value(rgbHex(118.4, 185.6, -3)), 118 * 65536 + 186 * 256);
  assert.equal(value(rgbHex(300, 0, 0)), 255 * 65536);
});
