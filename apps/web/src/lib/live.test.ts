import assert from "node:assert/strict";
import { test } from "node:test";
import { liveState } from "./live.ts";

test("live, a lost connection, and parts that are down; not connected is not down", () => {
  assert.equal(liveState("open", [{ part: "ai", state: "not_connected" }]).text, "Live");
  assert.equal(liveState("open", [{ part: "model", state: "down" }]).text, "The model: not answering");
  assert.equal(liveState("open", [{ part: "model", state: "down" }, { part: "api", state: "down" }]).text, "2 parts not answering");
  assert.equal(liveState("reconnecting", []).tone, "warn");
  assert.equal(liveState("connecting", []).text, "Connecting");
});
