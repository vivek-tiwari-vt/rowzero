import type { Health, Telemetry } from "./api/types.ts";
import { engineState, isFailover, type EngineDot } from "./engine.ts";
import { integer, ms } from "./format.ts";

export interface HardwareRow {
  label: string;
  value: string;
  mono?: boolean;
  dot?: EngineDot;
  /** Set on the engine row when the worker runs on a tier other than primary. */
  failover?: boolean;
}

/** `2026-12-21T14:03:09+00:00` becomes `2026-12-21 14:03 UTC`; text that is not a date is shown as received. */
export function utcStamp(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** Only fields the API reported. Telemetry, being newer, wins over /health. */
export function hardwareRows(health: Health | null, telemetry: Telemetry | null): HardwareRow[] {
  const worker = health?.gpu_worker;
  const rows: HardwareRow[] = [];
  const engine = telemetry?.engine_used ?? worker?.engine_used ?? null;
  const tier = telemetry?.tier ?? worker?.tier;
  if (engine) {
    const state = engineState(engine);
    rows.push({ label: "Engine", value: state.label, mono: state.verbatim, dot: state.dot, failover: isFailover(tier) });
  } else if (worker && !worker.connected) {
    rows.push({ label: "Engine", value: "No GPU worker", dot: "hollow" });
  }
  const device = telemetry?.gpu_device_name ?? worker?.device_name;
  if (device) rows.push({ label: "Device", value: device });
  if (tier) rows.push({ label: "Tier", value: tier, mono: true });
  const vram = telemetry?.gpu_vram_allocated_mb ?? worker?.vram_mb;
  if (vram !== undefined && vram !== null && device !== "cpu") rows.push({ label: "VRAM", value: `${integer(vram)} MB` });
  const factory = health?.nebius_token_factory;
  if (factory?.connected) {
    if (factory.fast_model) rows.push({ label: "Fast model", value: factory.fast_model, mono: true });
    if (factory.reasoning_model) rows.push({ label: "Reasoning model", value: factory.reasoning_model, mono: true });
  } else if (factory) {
    rows.push({ label: "Models", value: "Token Factory not connected" });
  }
  if (worker?.checkpoint_store) rows.push({ label: "Checkpoint store", value: worker.checkpoint_store, mono: true });
  if (worker?.last_checkpoint_at) rows.push({ label: "Last checkpoint", value: utcStamp(worker.last_checkpoint_at) });
  if (telemetry) {
    rows.push({ label: "GPU inference time", value: ms(telemetry.gpu_inference_ms) });
    rows.push({ label: "Rows scored in that batch", value: integer(telemetry.rows_scored) });
  }
  return rows;
}
