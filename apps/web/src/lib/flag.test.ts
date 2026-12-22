import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberedFlag } from "./flag.ts";

test("a flag is remembered, and still switches when storage can be read but not written", () => {
  const kept = new Map<string, string>();
  const good = rememberedFlag("k", () => ({ getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) }));
  good.write(true);
  assert.equal(good.read(), true);
  assert.equal(kept.get("k"), "1");

  const full = rememberedFlag("k", () => ({
    getItem: () => null,
    setItem: () => {
      throw new Error("quota");
    },
  }));
  full.write(true);
  assert.equal(full.read(), true);
  full.write(false);
  assert.equal(full.read(), false);
});
