import assert from "node:assert/strict";
import { test } from "node:test";
import { isOrdinary } from "./filter.ts";
import { fold, FOLD_AT, toggleFold } from "./fold.ts";

let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const STATUSES = ["no_action", "no_action", "no_action", "awaiting_approval", "auto_executed", "no_viable_action"] as const;

test("no order is lost or moved, and none that needs a person is folded", () => {
  for (let run = 0; run < 500; run += 1) {
    const rows = Array.from({ length: Math.floor(random() * 30) }, (_, i) => ({ id: `o${i}`, execution_status: STATUSES[Math.floor(random() * STATUSES.length)]! }));
    const lines = fold(rows, isOrdinary);
    const back = lines.flatMap((line) => (line.kind === "row" ? [line.row] : line.rows));
    assert.deepEqual(back, rows);
    for (const line of lines) {
      if (line.kind !== "fold") continue;
      assert.ok(line.rows.length >= FOLD_AT);
      assert.ok(line.rows.every((row) => row.execution_status === "no_action"));
    }
  }
});

test("an open fold keeps its line and shows its rows, and keeps its name when rows arrive on top", () => {
  const rows = ["a", "b", "c"].map((id) => ({ id }));
  assert.deepEqual(fold(rows, () => true, new Set(["c"])).map((line) => line.kind), ["fold", "row", "row", "row"]);
  assert.equal(fold([{ id: "new" }, ...rows], () => true, new Set(["c"]))[0]!.kind, "fold");
});

test("an open fold stays open when an older page adds rows at its end, and a press closes all of them", () => {
  const rows = ["a", "b", "c"].map((id) => ({ id }));
  const press = (opened: ReadonlySet<string>, list: typeof rows) => {
    const line = fold(list, () => true, opened)[0]!;
    assert.ok(line.kind === "fold");
    return toggleFold(opened, line);
  };
  const open = press(new Set(), rows);
  const longer = [...rows, { id: "d" }, { id: "e" }];
  assert.equal(fold(longer, () => true, open).length, 6);
  assert.equal(fold(longer, () => true, press(open, longer)).length, 1);
});
