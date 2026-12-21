import assert from "node:assert/strict";
import { test } from "node:test";
import type { Health, Telemetry } from "./api/types.ts";
import { hardwareRows, utcStamp } from "./finopsHardware.ts";

const health: Health = {
  status: "ok",
  nebius_token_factory: { connected: false, base_url: "x", fast_model: null, reasoning_model: null },
  gpu_worker: {
    connected: true,
    tier: "small",
    engine_used: "kumo-tabular-small-cpu",
    device_name: "cpu",
    vram_mb: 0,
    last_checkpoint_at: null,
    checkpoint_store: null,
  },
};
const telemetry: Telemetry = {
  gpu_inference_ms: 42,
  gpu_device_name: "cpu",
  gpu_vram_allocated_mb: 0,
  engine_used: "kumo-tabular-small-cpu",
  tier: "small",
  rows_scored: 8,
  unobserved_classes: [],
};

test("fields the API did not report are omitted", () => {
  const labels = hardwareRows(health, null).map((row) => row.label);
  assert.deepEqual(labels, ["Engine", "Device", "Tier", "Models"]);
  const gpu = hardwareRows({ ...health, gpu_worker: { ...health.gpu_worker, device_name: "NVIDIA L4", vram_mb: 512 } }, null);
  assert.equal(gpu.find((row) => row.label === "VRAM")?.value, "512 MB");
  assert.equal(hardwareRows(null, null).length, 0);
});

test("telemetry adds the batch figures and the engine uses the badge wording", () => {
  const rows = hardwareRows(health, telemetry);
  assert.equal(rows[0]?.value, "Kumo Tabular, CPU");
  assert.deepEqual(rows.slice(-2).map((row) => row.value), ["42 ms", "8"]);
});

test("the engine row carries Failover only when the tier is not primary", () => {
  assert.equal(hardwareRows(health, null)[0]?.failover, true);
  assert.equal(hardwareRows({ ...health, gpu_worker: { ...health.gpu_worker, tier: "primary" } }, null)[0]?.failover, false);
});

test("a connected Token Factory lists both model ids", () => {
  const connected = { ...health, nebius_token_factory: { ...health.nebius_token_factory, connected: true, fast_model: "a/fast", reasoning_model: "b/think" } };
  assert.deepEqual(hardwareRows(connected, null).filter((row) => row.mono && row.label.endsWith("model")).map((row) => row.value), ["a/fast", "b/think"]);
});

test("checkpoint time is shown in UTC", () => {
  assert.equal(utcStamp("2026-12-21T14:03:09+00:00"), "2026-12-21 14:03 UTC");
  assert.equal(utcStamp("not a date"), "not a date");
});
