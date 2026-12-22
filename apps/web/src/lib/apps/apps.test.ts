import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConnectedApp } from "../api/types.ts";
import { graphHeight, TIGHT } from "../layout/graph.ts";
import { answerFor, appInfo, cardDetail, FLOW_HEIGHT, offersConnect, panelLabel, isUnsettled, canRetry, connectedFirst, inOrder, shownApps, orderGraph, sendFinding, sentAnswer, webUrl } from "./apps.ts";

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
  assert.equal(sendFinding([app("practice_orders", "ready"), app("chat", "needs_key")]), "Fixes reach only the practice order book. One other app is not connected yet");
  assert.equal(sendFinding([app("practice_orders", "off")]), "Fixes reach no app now");
  assert.equal(sendFinding([app("a", "ready"), app("b", "ready")]), "Fixes reach 2 apps");
  assert.equal(sendFinding([app("practice_orders", "off"), app("chat", "needs_key"), app("todo", "needs_key")]), "Fixes reach no app now. Two apps are not connected yet");
});

test("an app this build does not know still has a name, and a sent message is not sent again", () => {
  assert.equal(appInfo("new_thing").name, "New thing");
  assert.equal(canRetry("sent"), false);
  assert.equal(canRetry("unsure"), true);
});

test("an order's answer names the apps that were asked", () => {
  assert.equal(sentAnswer([{ app: "practice_orders", status: "sent" }, { app: "chat", status: "not_connected" }]), "Practice order book: sent");
  assert.equal(sentAnswer([{ app: "chat", status: "not_connected" }]), "Not sent: no app for it is connected");
  assert.equal(sentAnswer([]), "Nothing was sent to an app");
});

test("no delivery for an order proves nothing once the list is full", () => {
  const rows = (n: number) => Array.from({ length: n }, () => ({ app: "practice_orders", status: "sent", decision_id: "new" }) as const);
  assert.equal(answerFor(rows(99), "old"), "Nothing was sent to an app");
  assert.equal(answerFor(rows(100), "old"), null);
  assert.equal(answerFor(rows(100), "new")?.startsWith("Practice order book: sent"), true);
});

test("only a message on its way or of unknown fate is asked about again", () => {
  const of = (status: "waiting" | "unsure" | "sent" | "failed") => isUnsettled([{ status, decision_id: "a" }], ["a"]);
  assert.deepEqual([of("waiting"), of("unsure"), of("sent"), of("failed")], [true, true, false, false]);
  assert.equal(isUnsettled([{ status: "waiting", decision_id: "b" }], ["a"]), false);
});

test("a stand-in never wears NVIDIA's name or the tick of a connected part", () => {
  const box = orderGraph([app("nvidia_tabular", "stand_in", false)], false, false, "orders").nodes[1]!;
  assert.deepEqual([box.label, box.word, box.state], ["Simple stand-in", "Not the NVIDIA model", "waiting"]);
});

test("only a web address becomes a link", () => {
  assert.equal(webUrl("https://example.org/a"), "https://example.org/a");
  for (const bad of ["javascript:alert(1)", " https://x", "data:text/html,x", "", null]) assert.equal(webUrl(bad), undefined);
});

test("a card says a thing once, and offers steps only for what they would fix", () => {
  const off = (detail: string) => ({ app: "chat", state: "needs_key" as const, detail });
  assert.equal(cardDetail(off("Not connected")), null);
  assert.equal(cardDetail(off("Not connected: needs a Composio key.")), "Needs a Composio key.");
  assert.equal(offersConnect(off("Not connected: needs a Composio key.")), true);
  assert.equal(offersConnect(off("Only the demo businesses send here.")), false);
  assert.equal(panelLabel(off("Not connected"), false, false), "How to connect");
  assert.equal(panelLabel(off("Only the demo businesses send here."), true, false), "Last message");
  assert.equal(panelLabel(off("Not connected"), true, true), "Messages and set-up");
  assert.equal(panelLabel(off("Only the demo businesses send here."), false, false), null);
});

test("failing, then connected, comes first, and nothing is lost or doubled", () => {
  const states = ["needs_key", "ready", "off", "stand_in", "failing", "ready"] as const;
  const apps = states.map((state, i) => ({ app: String(i), state })) as unknown as Parameters<typeof connectedFirst>[0];
  assert.deepEqual(connectedFirst(apps).map((one) => one.app), ["4", "1", "5", "2", "3", "0"]);
  const many = [...apps, ...apps.map((one) => ({ ...one, app: `${one.app}b` }))];
  assert.deepEqual(shownApps(connectedFirst(many), false).map((one) => one.app), ["4", "4b", "1", "5", "1b", "5b"]);
  assert.equal(shownApps(many, true).length, 12);
  // Switching one off leaves every card where it was.
  const ids = connectedFirst(apps).map((one) => one.app);
  const switched = apps.map((one) => (one.app === "1" ? { ...one, state: "off" as const } : one));
  assert.deepEqual(inOrder(switched, ids).map((one) => one.app), ids);
  assert.deepEqual(inOrder(apps, ids.slice(1)).map((one) => one.app), [...ids.slice(1), ids[0]]);
});

test("the flow card holds the height of five apps before they are known", () => {
  const apps = [app("nvidia_tabular", "ready", false), ...Array.from({ length: 5 }, (_, i) => app(`app_${i}`, "ready"))];
  const { nodes, edges } = orderGraph(apps, true, true, "orders");
  assert.equal(graphHeight(nodes, edges, TIGHT), FLOW_HEIGHT);
});
