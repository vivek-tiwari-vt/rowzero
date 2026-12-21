import assert from "node:assert/strict";
import { test } from "node:test";
import { engineState } from "./engine.ts";

test("three known engines", () => {
  assert.equal(engineState("kumo-tlp+kumo-tabular-large-cuda").dot, "nvidia");
  assert.equal(engineState("kumo-tabular-small-cpu").dot, "warn");
  assert.equal(engineState("kumo-tabular-small-cpu").label, "CPU failover, degraded");
  assert.equal(engineState("cpu-dev-fallback").label, "Dev fallback");
});

test("an unknown label renders as itself, muted", () => {
  assert.deepEqual(engineState("some-new-engine"), { dot: "hollow", label: "some-new-engine", degraded: false, verbatim: true });
  assert.equal(engineState("constructor").label, "constructor");
});
