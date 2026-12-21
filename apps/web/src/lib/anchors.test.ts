import assert from "node:assert/strict";
import { test } from "node:test";
import type { Anchor } from "./api/types.ts";
import { groupAnchors } from "./anchors.ts";

const anchor = (id: string, label: string) => ({ id, assigned_label: label }) as Anchor;

test("groupAnchors: policy order first, unknown labels after, empty classes left out", () => {
  const groups = groupAnchors([anchor("1", "fraud"), anchor("2", "ok"), anchor("3", "stale"), anchor("4", "fraud")], ["ok", "fraud", "chargeback"]);
  assert.deepEqual(
    groups.map((group) => [group.label, group.anchors.map((a) => a.id)]),
    [
      ["ok", ["2"]],
      ["fraud", ["1", "4"]],
      ["stale", ["3"]],
    ],
  );
});

test("loop: every anchor lands in exactly one group", () => {
  const classes = ["a", "b", "c"];
  for (let count = 0; count <= 40; count += 1) {
    const anchors = Array.from({ length: count }, (_, at) => anchor(String(at), ["a", "b", "c", "z"][at % 4] ?? "a"));
    const groups = groupAnchors(anchors, classes);
    assert.equal(groups.reduce((sum, group) => sum + group.anchors.length, 0), count);
    assert.ok(groups.every((group) => group.anchors.length > 0));
  }
});
