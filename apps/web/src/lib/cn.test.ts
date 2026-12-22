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

test("the display size, the band and toast heights and the notification panel sizes replace their stock counterparts", () => {
  assert.equal(cn("text-hero", "text-display"), "text-display");
  assert.equal(cn("text-display", "text-muted"), "text-display text-muted");
  assert.equal(cn("h-full", "h-band"), "h-band");
  assert.equal(cn("h-full", "h-toast"), "h-toast");
  assert.equal(cn("w-full", "w-notify"), "w-notify");
  assert.equal(cn("max-h-full", "max-h-notify"), "max-h-notify");
});

test("the card padding and the new widths replace their stock counterparts", () => {
  assert.equal(cn("text-lede", "text-secondary"), "text-lede text-secondary");
  assert.equal(cn("p-3", "p-card"), "p-card");
  assert.equal(cn("max-w-page", "max-w-narrow"), "max-w-narrow");
});
