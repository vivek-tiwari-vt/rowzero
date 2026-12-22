import assert from "node:assert/strict";
import { centsDown, spendBar } from "./spend.ts";

assert.equal(spendBar({ used: 1, limit: 0 }), null);
assert.deepEqual(spendBar({ used: 0.5, limit: 2 }), { used: 0.25, expected: null, isReached: false });
assert.deepEqual(spendBar({ used: 3, limit: 2, expected: { low: 1, high: 4 } }), { used: 1, expected: { from: 0.5, to: 1 }, isReached: true });
assert.equal(centsDown(1.297), 1.29);
assert.equal(centsDown(1.3), 1.3);
