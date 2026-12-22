import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part } from "./api/types.ts";
import { heard, isRealLine, liveState } from "./live.ts";

test("live, a lost connection, and parts that are down; not connected is not down", () => {
  assert.equal(liveState("open", [{ part: "ai", state: "not_connected" }]).text, "Live");
  assert.equal(liveState("open", [{ part: "model", state: "down" }]).text, "The model: not answering");
  assert.equal(liveState("open", [{ part: "model", state: "down" }, { part: "api", state: "down" }]).text, "2 parts not answering");
  assert.equal(liveState("reconnecting", []).tone, "warn");
  assert.equal(liveState("connecting", []).text, "Connecting");
});

test("only a part that worked and stopped is down", () => {
  const part = (state: Part["state"], ...running: number[]) =>
    ({ part: "ai", state, detail: "", latency_ms: null, since: null, uptime: running.map((n) => ({ at: "", samples: 1, running: n, latency_ms: null })) }) satisfies Part;
  assert.equal(heard([part("down")])[0]!.state, "not_connected");
  assert.equal(heard([part("down", 0, 0)])[0]!.state, "not_connected");
  assert.equal(heard([part("down", 1, 0)])[0]!.state, "down");
  assert.equal(heard([part("running", 0)])[0]!.state, "running");
});

test("a part that stopped more than a day ago is still down; every check keeps one time, so a later state proves an earlier one", () => {
  const part = (name: Part["part"], state: Part["state"], since: string) =>
    ({ part: name, state, detail: "", latency_ms: null, since, uptime: [{ at: "", samples: 60, running: 0, latency_ms: null }] }) satisfies Part;
  const first = "2026-12-01T00:00:00Z";
  const stopped = [part("ai", "not_connected", first), part("model", "down", "2026-12-20T00:00:00Z")];
  assert.equal(heard(stopped)[1]!.state, "down");
  assert.equal(heard([part("ai", "not_connected", first), part("model", "down", first)])[1]!.state, "not_connected");
});

test("no notice for a part that was never connected", () => {
  const line = { kind: "part_down", details: { part: "ai" } } as const;
  assert.equal(isRealLine(line, [{ part: "ai", state: "not_connected" }]), false);
  assert.equal(isRealLine(line, [{ part: "ai", state: "down" }]), true);
  assert.equal(isRealLine({ ...line, kind: "part_up" }, [{ part: "ai", state: "not_connected" }]), true);
});
