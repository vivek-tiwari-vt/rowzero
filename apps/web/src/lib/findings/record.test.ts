import assert from "node:assert/strict";
import { test } from "node:test";
import type { UptimeRow } from "../charts.ts";
import { aiFinding, busyFinding, partsFinding, responseFinding, runsFinding, speedFinding, stepsFinding } from "./record.ts";

const part = (tone: UptimeRow["tone"], label = "The model"): UptimeRow => ({ id: label, label, state: "", tone, bars: [] });

test("parts: the worst news is the title", () => {
  assert.equal(partsFinding([]), "No part has been checked yet");
  assert.equal(partsFinding([part("safe"), part("critical"), part("warn")]), "The model is not running");
  assert.equal(partsFinding([part("safe"), part("warn")]), "The model is answering slowly");
  assert.equal(partsFinding([part("safe"), part("neutral")]), "1 part running, 1 not connected");
  assert.equal(partsFinding([part("safe"), part("safe")]), "All 2 parts are running");
});

test("empty windows say so", () => {
  assert.match(responseFinding([null, null]), /^No order/);
  assert.match(speedFinding([{ label: "Under 100 ms", value: 0 }]), /^No order/);
  assert.match(busyFinding([{ orders: 0 }], ["10:00"]), /^No order/);
  assert.match(stepsFinding([]), /^No step/);
  assert.match(runsFinding([]), /^No run/);
  assert.equal(runsFinding([{ value: 90_000 }]), "The longest of these took 90\u00a0s");
  assert.equal(runsFinding([], 3), "None of the longest runs has a name here");
  assert.match(aiFinding([], String), /^The AI that reads and writes was not/);
});

test("figures come from the data, over seeded inputs", () => {
  let seed = 11;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 100; run++) {
    const values = Array.from({ length: 1 + random(9) }, () => 1 + random(500));
    const most = Math.max(...values);
    assert.ok(busyFinding(values.map((orders) => ({ orders })), values.map((_, i) => `${i}`)).includes(`at ${values.indexOf(most)} UTC, with ${most} order`));
    assert.ok(speedFinding(values.map((value, i) => ({ label: `Band ${i}`, value }))).startsWith(`${most} of `));
  }
  assert.equal(speedFinding([{ label: "Under 100 ms", value: 1 }]), "1 of 1 order took under 100 ms");
  assert.equal(aiFinding([{ calls: 2, cost: null }], String), "2 calls to the AI that reads and writes, with no price set");
});
