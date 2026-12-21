import assert from "node:assert/strict";
import { test } from "node:test";
import { engineState, isFailover } from "./engine.ts";

test("three known engines", () => {
  assert.deepEqual(engineState("kumo-tlp+kumo-tabular-large-cuda"), { dot: "nvidia", label: "NVIDIA GPU", verbatim: false });
  assert.deepEqual(engineState("kumo-tabular-small-cpu"), { dot: "nvidia-ring", label: "Kumo Tabular, CPU", verbatim: false });
  assert.deepEqual(engineState("cpu-dev-fallback"), { dot: "hollow", label: "Dev fallback", verbatim: false });
});

test("an unknown label renders as itself, muted", () => {
  assert.deepEqual(engineState("some-new-engine"), { dot: "hollow", label: "some-new-engine", verbatim: true });
  assert.equal(engineState("constructor").label, "constructor");
});

test("failover is any tier other than primary; no tier is not a failover", () => {
  assert.equal(isFailover("primary"), false);
  assert.equal(isFailover("failover"), true);
  assert.equal(isFailover("cpu-fallback"), true);
  assert.equal(isFailover(null), false);
  assert.equal(isFailover(undefined), false);
});
