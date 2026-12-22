import assert from "node:assert/strict";
import { test } from "node:test";
import type { Decision, PreemptionDrill, StreamState } from "./api/types.ts";
import {
  FILTERS,
  MAX_NOTIFICATIONS,
  MAX_TOASTS,
  clock,
  filterItems,
  fromApiError,
  fromDecision,
  fromDrill,
  fromLift,
  fromPolicy,
  groupText,
  initialNotifications,
  initialTrack,
  notificationReducer,
  streamNotices,
  unreadCount,
  visibleToasts,
  type NotificationChange,
  type NotificationDraft,
  type NotificationState,
} from "./notifications.ts";
import type { StreamSignal } from "./stream.ts";

const decision = (over: Partial<Decision> = {}): Decision =>
  ({
    id: "d1",
    external_row_id: "txn_1",
    workspace_slug: "fintech_checkout",
    execution_status: "awaiting_approval",
    value_at_risk_usd: 400,
    executed_action: null,
    ...over,
  }) as Decision;

const status = (position: number, total = 10): StreamState => ({ position, total, running: true, speed_ms: 900 });

const drill = (over: Partial<PreemptionDrill> = {}): PreemptionDrill =>
  ({
    anchors_restored: 32,
    bundles_restored: 2,
    checkpoint_store: "s3://x",
    engine_used: "kumo-tabular-small-cpu",
    flush_ms: 10,
    recovery_ms: 480,
    refit_ms: 100,
    restore_ms: 200,
    tier: "failover",
    zero_loss: true,
    ...over,
  }) as PreemptionDrill;

const draft = (over: Partial<NotificationDraft> = {}): NotificationDraft => ({
  kind: "done",
  tone: "safe",
  title: "Done",
  detail: "x",
  action: null,
  ...over,
});

const add = (state: NotificationState, made: NotificationDraft, at = 0) => notificationReducer(state, { type: "add", draft: made, at });

test("a row that needs review becomes a one-row group with a Show first row action", () => {
  const made = fromDecision(decision());
  assert.equal(made?.kind, "risk");
  assert.deepEqual(made?.group, { type: "review", rows: 1, usd: 400 });
  assert.equal(made?.title, "1 row needs review");
  assert.deepEqual(made?.action, { label: "Show first row", slug: "fintech_checkout", rowId: "d1" });
});

test("an auto-executed rescue is a done group; other states raise nothing", () => {
  const made = fromDecision(decision({ execution_status: "auto_executed", executed_action: { delta_ev_usd: 120 } as Decision["executed_action"] }));
  assert.equal(made?.kind, "done");
  assert.equal(made?.detail, "+$120 expected net value");
  for (const execution_status of ["no_action", "no_viable_action", "shadow_logged", "approved"] as const) {
    assert.equal(fromDecision(decision({ execution_status })), null);
  }
});

test("rows of one kind join the newest unread notification of that kind; reading closes the group", () => {
  let state = add(initialNotifications, fromDecision(decision({ id: "a", value_at_risk_usd: 1000 }))!, 1000);
  state = add(state, fromDecision(decision({ id: "b", value_at_risk_usd: 840 }))!, 1000 + 60 * 60 * 1000);
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0]?.title, "2 rows need review");
  assert.equal(state.items[0]?.detail, "$1,840 at risk");
  assert.equal(state.items[0]?.action?.rowId, "a");
  assert.equal(state.items[0]?.at, 1000 + 60 * 60 * 1000);
  assert.equal(state.items[0]?.id, 1);
  state = notificationReducer(state, { type: "read", filter: "all" });
  state = add(state, fromDecision(decision({ id: "c" }))!, 5000 * 1000);
  assert.equal(state.items.length, 2);
  assert.equal(state.items[0]?.title, "1 row needs review");
  assert.equal(state.items[1]?.title, "2 rows need review");
  assert.equal(groupText({ type: "review", rows: 6, usd: 1840 }).title, "6 rows need review");
});

test("rows of different kinds never join each other, and each kind keeps its own open group", () => {
  const auto = (id: string) => fromDecision(decision({ id, execution_status: "auto_executed", executed_action: { delta_ev_usd: 10 } as Decision["executed_action"] }))!;
  let state = add(initialNotifications, auto("a"));
  state = add(state, fromDecision(decision({ id: "b" }))!);
  state = add(state, auto("c"));
  state = add(state, fromDecision(decision({ id: "d" }))!);
  assert.deepEqual(state.items.map((item) => item.title), ["2 rows need review", "2 rescues auto-executed"]);
});

test("a row joining an unread group keeps its toast and does not toast twice", () => {
  let state = add(initialNotifications, fromDecision(decision())!, 0);
  state = add(state, fromDecision(decision({ id: "z" }))!, 10);
  assert.equal(unreadCount(state.items), 1);
  assert.deepEqual(visibleToasts(state.items).map((item) => item.title), ["2 rows need review"]);
  state = notificationReducer(state, { type: "dismissToast", id: 1 });
  state = add(state, fromDecision(decision({ id: "y" }))!, 20);
  assert.equal(visibleToasts(state.items).length, 0);
  assert.equal(state.items[0]?.title, "3 rows need review");
});

test("a keyed notification is recorded once per session even after it leaves the list", () => {
  const keyed = draft({ kind: "system", tone: "muted", key: "system:token-factory" });
  let state = add(initialNotifications, keyed);
  state = add(state, keyed);
  assert.equal(state.items.length, 1);
  for (let i = 0; i < MAX_NOTIFICATIONS + 5; i += 1) state = add(state, draft());
  assert.equal(state.items.filter((item) => item.kind === "system").length, 0);
  state = add(state, keyed);
  assert.equal(state.items.filter((item) => item.kind === "system").length, 0);
});

test("system notifications never toast; at most three toasts show and the newest win", () => {
  let state = add(initialNotifications, draft({ kind: "system", tone: "muted" }));
  assert.equal(visibleToasts(state.items).length, 0);
  for (let i = 0; i < 5; i += 1) state = add(state, draft({ title: `n${i}` }));
  assert.deepEqual(visibleToasts(state.items).map((item) => item.title), ["n4", "n3", "n2"]);
  state = notificationReducer(state, { type: "dismissToast", id: state.items[0]!.id });
  assert.equal(visibleToasts(state.items).length, 2);
});

test("filters keep their kind; reading by filter leaves the rest unread", () => {
  let state = add(initialNotifications, draft({ kind: "risk", tone: "warn" }));
  state = add(state, draft({ kind: "system", tone: "muted" }));
  state = add(state, draft({ kind: "done" }));
  assert.deepEqual(FILTERS.map((f) => f.value), ["all", "risk", "done", "system"]);
  assert.equal(filterItems(state.items, "all").length, 3);
  assert.equal(filterItems(state.items, "risk").length, 1);
  assert.equal(filterItems(state.items, "done").length, 1);
  assert.equal(filterItems(state.items, "system").length, 1);
  state = notificationReducer(state, { type: "read", filter: "system" });
  assert.equal(unreadCount(state.items), 2);
  state = notificationReducer(state, { type: "read", filter: "all" });
  assert.equal(unreadCount(state.items), 0);
});

test("clock shows HH:MM:SS with leading zeros", () => {
  assert.equal(clock(new Date(2026, 11, 21, 9, 5, 7).getTime()), "09:05:07");
});

function sequence(seed: number): NotificationChange[] {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const kinds = ["risk", "done", "system"] as const;
  const filters = ["all", "risk", "done", "system"] as const;
  const steps: NotificationChange[] = [];
  let at = 0;
  for (let i = 0; i < 300; i += 1) {
    at += Math.floor(next() * 2500);
    const roll = next();
    if (roll < 0.55) {
      const kind = kinds[Math.floor(next() * 3)]!;
      const grouped = kind !== "system" && next() < 0.5;
      steps.push({
        type: "add",
        at,
        draft: draft({
          kind,
          key: next() < 0.15 ? `k${Math.floor(next() * 5)}` : undefined,
          group: grouped ? { type: next() < 0.5 ? "review" : "auto", rows: 1, usd: Math.floor(next() * 500) } : undefined,
        }),
      });
    } else if (roll < 0.75) steps.push({ type: "read", filter: filters[Math.floor(next() * 4)]! });
    else steps.push({ type: "dismissToast", id: 1 + Math.floor(next() * 80) });
  }
  return steps;
}

test("for arbitrary sequences the cap, the toast limit, the unread count and the ids hold", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    let state = initialNotifications;
    for (const step of sequence(seed)) {
      state = notificationReducer(state, step);
      assert.ok(state.items.length <= MAX_NOTIFICATIONS);
      assert.ok(visibleToasts(state.items).length <= MAX_TOASTS);
      assert.equal(unreadCount(state.items), state.items.filter((item) => !item.read).length);
      assert.equal(new Set(state.items.map((item) => item.id)).size, state.items.length);
      assert.ok(state.items.every((item) => item.kind !== "system" || !item.toast));
      assert.ok(state.items.every((item) => item.group === null || item.group.rows >= 1));
      for (const type of ["review", "auto"] as const) {
        const open = state.items.filter((item) => item.group?.type === type && !item.read);
        assert.ok(open.length <= 1, "at most one open group per kind");
        const newest = state.items.find((item) => item.group?.type === type);
        assert.ok(open.length === 0 || newest === open[0], "the open group is the newest of its kind");
      }
    }
    assert.equal(new Set(state.seen).size, state.seen.length);
    const ids = state.items.map((item) => item.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
  }
});

test("mappers read the API's fields", () => {
  assert.equal(fromPolicy(3, 412).detail, "Version 3 in 412 ms");
  assert.equal(fromApiError({ status: 0, detail: "Cannot reach the API" })?.key, "system:api-unreachable");
  assert.equal(fromApiError({ status: 500, detail: "boom" }), null);
  const lift = fromLift({ applies: "now", anchor_count: 33, anchor_source: "confirm", decision_id: "d1", engine_used: "e", f1_before: 0.71, f1_after: 0.75, validation_rows: 120 });
  assert.equal(lift.title, "Anchor taught, F1 +0.04");
  assert.equal(lift.detail, "0.71 → 0.75 on 120 validation rows");
  assert.equal(fromLift({ applies: "now", anchor_count: 33, anchor_source: "override", decision_id: "d2", engine_used: "e", f1_before: null, f1_after: null, validation_rows: 0 }).title, "Anchor taught");
});

test("the same drill from the stream and from the click is one notification", () => {
  let state = add(initialNotifications, fromDrill(drill()));
  state = add(state, fromDrill(drill()));
  assert.equal(state.items.length, 1);
  assert.equal(fromDrill(drill({ zero_loss: false })).kind, "risk");
});

const run = (signals: StreamSignal[]) => {
  let track = initialTrack;
  const titles: string[] = [];
  for (const signal of signals) {
    const result = streamNotices(track, signal);
    track = result.track;
    titles.push(...result.drafts.map((made) => made.title));
  }
  return titles;
};
const statusEvent = (state: StreamState): StreamSignal => ({ type: "event", event: { event: "stream_status", data: state } });

test("a stream that was already finished when we connected does not announce itself; one that finishes does", () => {
  assert.deepEqual(run([statusEvent(status(10)), statusEvent(status(10))]), []);
  assert.deepEqual(run([statusEvent(status(9)), statusEvent(status(10)), statusEvent(status(10))]), ["Stream finished"]);
  assert.deepEqual(run([statusEvent(status(10)), { type: "clear" }, statusEvent(status(9)), statusEvent(status(10))]), ["Stream finished"]);
});

test("only a lost connection that had been open is a reconnect", () => {
  const c = (connection: "connecting" | "open" | "reconnecting"): StreamSignal => ({ type: "connection", connection });
  assert.deepEqual(run([c("reconnecting"), c("open")]), []);
  assert.deepEqual(run([c("open"), c("reconnecting"), c("open")]), ["Stream reconnecting", "Stream reconnected"]);
});

test("a burst is raised from the accepted control call; play and pause say nothing", () => {
  assert.deepEqual(run([{ type: "control", action: "inject_anomaly_burst", state: status(3) }]), ["Drift burst injected"]);
  assert.deepEqual(run([{ type: "control", action: "pause", state: status(3) }]), []);
});

test("stream events map to their notifications", () => {
  const event = (name: string, data: unknown) => ({ type: "event", event: { event: name, data } }) as StreamSignal;
  assert.deepEqual(run([event("decision_created", decision())]), ["1 row needs review"]);
  assert.deepEqual(run([event("decision_created", decision({ execution_status: "no_action" }))]), []);
  assert.deepEqual(run([event("stream_error", { message: "boom" })]), ["Stream error"]);
  assert.deepEqual(run([event("workspace_kpis", {}), event("finops_telemetry", {})]), []);
  assert.deepEqual(run([event("spot_failover_recovered", drill())]), ["Failover recovered"]);
});
