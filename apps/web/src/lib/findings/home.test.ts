import assert from "node:assert/strict";
import { test } from "node:test";
import { busyTimesFinding, busyWindow, homeFigures, moneyFinding, moneyGroups, needsYou, ownWorkLine, sendNote, startedAlone, waitingNow, whyNotAlone } from "./home.ts";

const noun = { one: "order", many: "orders" };
const STATUSES = ["no_action", "auto_executed", "approved", "awaiting_approval", "declined"] as const;

/** Seeded, so a failure comes back. */
function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}
function orders(seed: number) {
  const next = random(seed);
  return Array.from({ length: Math.floor(next() * 300) }, (_, i) => ({
    status: STATUSES[Math.floor(next() * STATUSES.length)],
    at_stake_usd: Math.floor(next() * 500),
    worth_usd: next() > 0.3 ? Math.floor(next() * 100) - 20 : null,
    created_at: new Date(Date.UTC(2026, 11, 21) + i * Math.floor(next() * 600_000)).toISOString(),
  })) as never[];
}

test("each line's runs add up to its total", () => {
  for (let seed = 1; seed <= 50; seed++) {
    for (const figure of homeFigures(orders(seed), noun)) {
      assert.ok((figure.trend?.length ?? 0) <= 24);
      assert.equal(figure.trend!.reduce((a, b) => a + b, 0), figure.value, `${figure.label}, seed ${seed}`);
    }
  }
});

test("figures are unknown, not zero, before they are read", () => {
  assert.deepEqual(homeFigures(null, noun).map((f) => [f.value, f.trend]), Array(4).fill([null, []]));
});

test("at stake and may go wrong are counted over the live line's orders when they are known", () => {
  const live = [{ isProblem: true, atStake: 7 }, { isProblem: false, atStake: 0 }, { isProblem: true, atStake: 3 }] as never;
  const [atStake, wrong] = homeFigures(orders(3), noun, live);
  assert.deepEqual([atStake.value, wrong.value, wrong.note], [10, 2, "Of 3 orders"]);
});

test("money is grouped by problem, biggest first, without fine orders", () => {
  const link = (source: string, target: string, at_stake_usd: number) => ({ source, target, orders: 1, at_stake_usd });
  const groups = moneyGroups([link("arrived", "problem:a", 30), link("problem:a", "approved", 30), link("fine", "no_action", 99), link("problem:b", "declined", 40), link("problem:b", "approved", 10)]);
  assert.deepEqual(groups.map((g) => [g.problem, g.atStake, g.parts.length]), [["b", 50, 2], ["a", 30, 1]]);
});

test("the money title", () => {
  const row = (name: string, atStake: number) => ({ name, atStake });
  assert.equal(moneyFinding([]), "No money has been at stake so far");
  assert.equal(moneyFinding([row("A", 0)]), "No money has been at stake so far");
  assert.equal(moneyFinding([row("A", 5)]), "“A” puts $5 at stake");
  assert.equal(moneyFinding([row("A", 5), row("B", 0)]), "“A” puts $5 at stake");
  assert.equal(moneyFinding([row("A", 9), row("B", 1)]), "“A” puts $9 at stake, more than all the rest together");
  assert.equal(moneyFinding([row("A", 4), row("B", 3), row("C", 3)]), "“A” puts $4 at stake, of $10 in all");
  assert.equal(moneyFinding([row("A", 4), row("B", 4)]), "2 problems put the most at stake, $4 each");
});

test("the strip holds the newest of a day, at least a minute wide", () => {
  assert.deepEqual(busyWindow([]).shown, []);
  for (let seed = 1; seed <= 50; seed++) {
    const all = orders(seed);
    if (!all.length) continue;
    const { shown, from, to } = busyWindow(all);
    assert.ok(shown.length >= 1 && shown.length <= 120 && to - from >= 300_000);
    assert.ok(shown.every((one) => one.at >= from && one.at <= to && one.at >= from));
  }
});

test("the busiest minute", () => {
  const at = (minute: number, second = 0) => Date.UTC(2026, 11, 21, 14, minute, second);
  assert.equal(busyTimesFinding([], noun), "No order has come in yet");
  assert.equal(busyTimesFinding([at(1), at(3), at(3, 9)], noun), "The busiest minute was 14:03 UTC, with 2 orders");
  assert.equal(busyTimesFinding([at(1), at(3)], noun), "The busiest minutes brought 1 order each");
  // Ten seconds apart, in two minutes of the clock: nothing is said about any stretch of 60 seconds.
  assert.equal(busyTimesFinding([at(1, 55), at(2, 5)], noun), "The busiest minutes brought 1 order each");
});

test("what it did on its own, since the last visit", () => {
  const one = (created_at: string, status = "auto_executed") => ({ status, created_at, worth_usd: 10 }) as never;
  const all = [one("2026-12-21T10:00:00Z"), one("2026-12-21T12:00:00Z"), one("2026-12-21T12:00:00Z", "approved")];
  assert.equal(ownWorkLine(all, null), "So far it started 2 fixes on its own, expected to be worth $20.");
  assert.equal(ownWorkLine(all, "2026-12-21T11:00:00Z"), "Since you last looked, 21 Dec, 11:00 UTC, it started 1 fix on its own, expected to be worth $10.");
  assert.equal(ownWorkLine(all, "2026-12-21T13:00:00Z"), "Since you last looked, 21 Dec, 13:00 UTC, it has started no fix on its own.");
});

const held = (id: number, usd: number, status = "awaiting_approval") =>
  ({ id: `o${id}`, execution_status: status, value_at_risk_usd: usd, created_at: `2026-12-21T10:${String(id).padStart(2, "0")}:00Z` }) as never;
const ids = (now: ReturnType<typeof waitingNow>) => [now!.orders.map((order) => order.id), now!.total];

test("what waits: the server's answer, brought up to date by the live list", () => {
  const answer = { decisions: [held(3, 5), held(1, 90)], total: 2 };
  assert.equal(waitingNow(null, [held(9, 1)], false), null);
  assert.deepEqual(ids(waitingNow(answer, [], false)), [["o1", "o3"], 2], "older than every loaded order");
  assert.deepEqual(ids(waitingNow(answer, [held(3, 5, "approved")], false)), [["o1"], 1], "answered here");
  assert.deepEqual(ids(waitingNow(answer, [held(4, 50), held(3, 5)], false)), [["o1", "o4", "o3"], 3], "one came in");
  assert.deepEqual(ids(waitingNow(answer, [held(4, 50, "declined")], false)), [["o1", "o3"], 2]);
  assert.deepEqual(ids(waitingNow(answer, [], true)), [[], 0], "after a reset the old answer counts for nothing");
  assert.deepEqual(ids(waitingNow(null, [held(2, 4)], true)), [["o2"], 1]);
  const cut = waitingNow({ decisions: [held(30, 5)], total: 140 }, [held(2, 4)], false)!;
  assert.deepEqual([cut.total, cut.isAll], [140, false], "older than the answer reaches, so already counted");
});

test("what the top of Home shows", () => {
  const none = { orders: [], total: 0, isAll: true };
  const some = { orders: [held(1, 5)], total: 4, isAll: true };
  const base = { loaded: 50, complete: false, waiting: none, failed: false, stream: { running: false, total: 240 } };
  const of = (change: object) => needsYou({ ...base, ...change });
  assert.equal(of({ waiting: null }), "loading", "unknown is not zero");
  assert.equal(of({ waiting: null, failed: true }), "unknown");
  assert.equal(of({ loaded: 0 }), "loading");
  assert.equal(of({ waiting: some }), "review");
  assert.equal(of({ waiting: { ...none, total: 2 } }), "loading");
  assert.equal(of({}), "clear");
  const empty = { loaded: 0, complete: true };
  assert.equal(of(empty), "start");
  assert.equal(of({ ...empty, stream: { running: true, total: 240 } }), "coming");
  assert.equal(of({ ...empty, stream: { running: false, total: 0 } }), "add");
  assert.equal(of({ ...empty, stream: null }), "add");
});

test("started on its own since the last visit", () => {
  assert.ok(startedAlone("auto_executed", "2026-12-21T10:00:00Z", null));
  assert.ok(!startedAlone("auto_executed", "2026-12-21T10:00:00Z", "2026-12-21T10:05:00Z"));
  assert.ok(!startedAlone("approved", "2026-12-21T10:00:00Z", null));
});

test("nothing connected is said of a list as the API sends it", () => {
  const app = (name: string, state: string, can_switch = false) => ({ app: name, state, can_switch }) as never;
  const list = (chat: string) => [app("practice_orders", "ready", true), app("order_sheet", "needs_key", true), app("chat", chat, true), app("nvidia_tabular", "ready"), app("hugging_face", "ready")];
  assert.equal(sendNote(list("needs_key")), "Fixes reach only the practice order book. Two other apps are not connected yet.");
  assert.equal(sendNote(list("ready")), null);
});

test("why nothing started alone", () => {
  const policy = (execution_mode: "shadow" | "copilot" | "autonomous") => ({ execution_mode, auto_approve_max_cost_usd: 50 });
  const nothing = { since: null, points: [], orders: [], noun };
  assert.equal(whyNotAlone(policy("autonomous"), false, nothing), "Fixes above $50 wait for you.");
  assert.equal(whyNotAlone(policy("copilot"), false, nothing), "It asks you first, unless one of your rules starts a fix.");
  assert.equal(whyNotAlone(policy("shadow"), false, nothing), "It only watches, so no fix starts by itself.");
  assert.equal(whyNotAlone(policy("autonomous"), true, nothing), "Everything is stopped, so no fix starts by itself.");
  const limit = (usd: number) => whyNotAlone({ execution_mode: "autonomous", auto_approve_max_cost_usd: usd }, false, nothing);
  assert.equal(limit(25.5), "Fixes above $25.50 wait for you.");
  assert.equal(limit(1000), "Fixes above $500 wait for you.");

  const since = "2026-12-22T09:05:00Z";
  const later = { created_at: "2026-12-22T09:06:00Z" };
  assert.equal(whyNotAlone(policy("autonomous"), false, { ...nothing, since, points: [{ created_at: since }] }), "No order has come in since then.");
  const held = { ...later, execution_status: "awaiting_approval" as const, decided_by: { by: "limit" as const, limit_usd: 40 } };
  assert.equal(whyNotAlone(policy("autonomous"), false, { since, points: [later], orders: [held], noun }), "The newest fix waits for you: over your $40 limit.");
});
