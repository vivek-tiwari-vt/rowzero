import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConnectedApp } from "../api/types.ts";
import { appInfo, canRetry, orderGraph, sendFinding } from "./apps.ts";

const app = (name: string, state: ConnectedApp["state"], can_switch = true) => ({ app: name, state, can_switch }) as ConnectedApp;
const STATES = ["ready", "off", "needs_key", "failing"] as const;

test("dots travel only while orders arrive, only to what is connected, and to an app only with a fix", () => {
  let seed = 5;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 100; run++) {
    const apps = [app("nvidia_tabular", STATES[random(4)], false), ...Array.from({ length: random(7) }, (_, i) => app(`app_${i}`, STATES[random(4)]))];
    const running = random(2) === 1;
    const sending = random(2) === 1;
    const { nodes, edges } = orderGraph(apps, running, sending, "orders");
    assert.equal(nodes.length, apps.length + 1);
    for (const edge of edges) {
      const ready = apps.find((one) => one.app === edge.target)!.state === "ready";
      assert.equal(edge.isBusy, running && ready && (sending || edge.target === "nvidia_tabular"));
    }
    assert.ok(nodes.every((node) => node.row >= 0));
  }
});

test("the title counts what a fix really reaches", () => {
  assert.equal(sendFinding([app("practice_orders", "ready"), app("chat", "needs_key")]), "A started fix reaches only the practice order book; 1 is not connected");
  assert.equal(sendFinding([app("practice_orders", "off")]), "A started fix reaches no app now");
  assert.equal(sendFinding([app("a", "ready"), app("b", "ready")]), "A started fix reaches 2 apps");
});

test("an app this build does not know still has a name, and a sent message is not sent again", () => {
  assert.equal(appInfo("new_thing").name, "New thing");
  assert.equal(canRetry("sent"), false);
  assert.equal(canRetry("unsure"), true);
});
