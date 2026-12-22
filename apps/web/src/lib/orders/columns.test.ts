import assert from "node:assert/strict";
import { test } from "node:test";
import { COLUMNS, draggedWidth, gridTemplate, layoutColumns, readWidths, type Widths } from "./columns.ts";

test("stored widths are kept within bounds and junk is dropped", () => {
  assert.deepEqual(readWidths(null), {});
  assert.deepEqual(readWidths("{oops"), {});
  assert.deepEqual(readWidths("3"), {});
  assert.deepEqual(readWidths('{"order":9000,"looks":1,"standout":50,"x":2,"fix":"a"}'), { order: 360, looks: 120 });
});

test("the columns never outgrow the frame, whatever was stored", () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 2000; run += 1) {
    const frame = 300 + Math.floor(random() * 1100);
    const stored: Widths = {};
    for (const column of COLUMNS) if (column.width && random() < 0.5) stored[column.key] = column.min + Math.floor(random() * (360 - column.min));
    const columns = layoutColumns(frame, stored);
    if (!columns) {
      assert.ok(frame < 408);
      continue;
    }
    const used = columns.reduce((sum, column) => sum + (column.width || column.min), 8 * (columns.length - 1) + 28);
    assert.ok(used <= frame);
    assert.equal(columns.filter((column) => column.width === 0).length, 1);
    for (const column of columns) {
      if (!column.width) continue;
      assert.ok(column.width >= column.min && column.width <= column.max);
      // Dragged as far as it goes, the table still fits.
      assert.ok(used - column.width + column.max <= frame);
    }
  }
});

test("a squeezed table keeps its shape with fewer columns", () => {
  const keys = (frame: number) => layoutColumns(frame, {})?.map((column) => column.key);
  assert.equal(keys(952)!.length, 6);
  assert.deepEqual(keys(672), ["order", "looks", "unusual", "fix", "status"]);
  assert.deepEqual(keys(420), ["order", "looks", "status"]);
  assert.equal(keys(300), undefined);
  assert.equal(layoutColumns(952, { order: 360 })!.length, 6);
  assert.match(gridTemplate(layoutColumns(0, { order: 150 })!), /^150px minmax\(200px, 1fr\) 144px/);
});

test("a drag follows the pointer from where it began, on whichever edge moves", () => {
  const column = { min: 100, max: 200 };
  assert.equal(draggedWidth({ ...column, edge: "right" }, 150, 10), 160);
  assert.equal(draggedWidth({ ...column, edge: "left" }, 150, 10), 140);
  assert.equal(draggedWidth({ ...column, edge: "left" }, 150, -500), 200);
});
