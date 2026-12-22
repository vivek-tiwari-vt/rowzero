import assert from "node:assert/strict";
import { test } from "node:test";
import { trackScrolled } from "./scrolledUnder.ts";

const scroller = (clientHeight = 800) => ({ clientHeight, scrollTop: 0, isConnected: true });

test("under stays while any tall scroller is away from its top", () => {
  const away = new Set<ReturnType<typeof scroller>>();
  const [page, side, table, small] = [scroller(), scroller(), scroller(700), scroller(100)];
  page.scrollTop = 300;
  assert.equal(trackScrolled(away, page, 848), true);
  side.scrollTop = 40;
  trackScrolled(away, side, 848);
  side.scrollTop = 0;
  assert.equal(trackScrolled(away, side, 848), true);
  // Sideways only: its scrollTop is 0.
  assert.equal(trackScrolled(away, table, 848), true);
  small.scrollTop = 0;
  assert.equal(trackScrolled(away, small, 848), true);
  page.scrollTop = 0;
  assert.equal(trackScrolled(away, page, 848), false);
  side.scrollTop = 40;
  trackScrolled(away, side, 848);
  side.isConnected = false;
  assert.equal(trackScrolled(away, table, 848), false);
});
