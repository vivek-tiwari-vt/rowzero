import assert from "node:assert/strict";
import { test } from "node:test";
import { yScale } from "./yAxis.ts";

test("a fixed 0 to 1 domain gets quarter ticks", () => {
  assert.deepEqual(yScale(0.2, 0.9, [0, 1]), { domain: [0, 1], ticks: [0, 0.25, 0.5, 0.75, 1] });
});

test("an auto edge grows to the next round value; a numeric edge stays", () => {
  assert.deepEqual(yScale(0, 1180, [0, "auto"]), { domain: [0, 1500], ticks: [0, 500, 1000, 1500] });
  assert.deepEqual(yScale(-300, 1180, ["auto", "auto"]).domain, [-500, 1500]);
  assert.deepEqual(yScale(2, 9, [0, "auto"]).ticks, [0, 2.5, 5, 7.5, 10]);
});

test("loop: ticks are evenly spaced, inside the domain, and few", () => {
  for (const edges of [[0, "auto"], ["auto", "auto"], [0, 1]] as const) {
    for (let seed = 0; seed < 400; seed += 1) {
      const lo = (seed % 7) * 13.7 - 40;
      const hi = lo + ((seed * 37) % 997) / 7 + 0.01;
      const { domain, ticks } = yScale(lo, hi, edges);
      assert.ok(ticks.length >= 2 && ticks.length <= 8, `count at ${seed}`);
      assert.ok(domain[0] <= ticks[0] && ticks[ticks.length - 1] <= domain[1] + 1e-9, `inside at ${seed}`);
      const step = ticks[1] - ticks[0];
      for (let at = 2; at < ticks.length; at += 1) assert.ok(Math.abs(ticks[at] - ticks[at - 1] - step) < step * 1e-6, `even at ${seed}`);
      if (edges[1] === "auto") assert.ok(domain[1] >= hi - 1e-9, `covers the data at ${seed}`);
      if (edges[0] === "auto") assert.ok(domain[0] <= lo + 1e-9, `covers the data at ${seed}`);
    }
  }
});

test("flat or empty data still gets a scale", () => {
  assert.deepEqual(yScale(0, 0, [0, "auto"]).domain, [0, 1]);
  assert.ok(yScale(5, 5, ["auto", "auto"]).ticks.length >= 2);
});
