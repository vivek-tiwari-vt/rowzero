import assert from "node:assert/strict";
import { test } from "node:test";
import { addressWith, openStep } from "./address.ts";

test("sets, replaces and removes, and leaves the rest", () => {
  const at = "http://x.test/app/orders?ws=shop&order=a#top";
  assert.equal(addressWith(at, { order: "b c" }), "http://x.test/app/orders?ws=shop&order=b+c#top");
  assert.equal(addressWith(at, { order: null, run: null }), "http://x.test/app/orders?ws=shop#top");
  assert.equal(addressWith(at, {}), at);
});

test("opening adds an entry, moving on and closing take its place", () => {
  const step = (now: string | null, next: string | null, missing = false) => openStep("/app/inbox", "/app/inbox", now, next, missing);
  assert.equal(step(null, "a"), "push");
  assert.equal(step("a", "b"), "replace");
  assert.equal(step("a", null), "replace");
  assert.equal(step("a", "a"), null);
  // What the address names is not there: Back from the next one must stay on the page.
  assert.equal(step("gone", "b", true), "push");
  assert.equal(step("gone", null, true), "replace");
});

test("nothing is written on another page than the one that asks", () => {
  assert.equal(openStep("/app/orders", "/app/inbox", "a", "b", false), null);
  assert.equal(openStep("/app/orders", "/app/inbox", null, "b", false), null);
});
