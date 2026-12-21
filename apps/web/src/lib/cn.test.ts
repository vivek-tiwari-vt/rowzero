import assert from "node:assert/strict";
import { test } from "node:test";
import { cn } from "./cn.ts";

test("size and colour classes of the replaced scale do not cancel each other", () => {
  assert.equal(cn("text-dense", "text-muted"), "text-dense text-muted");
  assert.equal(cn("text-dense", "text-title"), "text-title");
  assert.equal(cn("text-muted", "text-primary"), "text-primary");
});

test("a custom width replaces w-full instead of sitting beside it", () => {
  assert.equal(cn("w-full", "w-badge"), "w-badge");
  assert.equal(cn("w-badge", "w-full"), "w-full");
});

test("custom heights, max widths and sizes replace their stock counterparts", () => {
  assert.equal(cn("h-full", "h-row"), "h-row");
  assert.equal(cn("max-w-full", "max-w-modal"), "max-w-modal");
  assert.equal(cn("size-4", "size-dot"), "size-dot");
});
