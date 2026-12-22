import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { withoutLines, actorName, kindName, markRead, mergeLines, notice, NOTIFY_GROUPS, NOTIFY_KINDS, setMuted, toastLines, unreadCount } from "./activity.ts";
import { initialStreamState, streamReducer } from "./stream.ts";
import type { ActivityKind, ActivityLine } from "./api/types.ts";

const openapi = JSON.parse(readFileSync(new URL("./api/openapi.json", import.meta.url), "utf8"));
const KINDS: ActivityKind[] = openapi.components.schemas.ActivityOut.properties.kind.enum;

const ORDER = { one: "order", many: "orders" };

const line = (kind: ActivityKind, id = "a", at = "2026-12-21T10:00:00Z", details: Record<string, unknown> = {}): ActivityLine => ({
  id,
  kind,
  created_at: at,
  details,
  actor: { kind: "guest", is_you: false, name: null },
  decision_id: null,
  external_row_id: null,
  trace_id: null,
  workspace_slug: "shop",
});

test("every kind in the contract has a name and a plain sentence, with and without details", () => {
  assert.ok(KINDS.length > 50);
  const full = { problem: "card_testing", at_stake_usd: 891, cost_usd: 31.5, role: "viewer", part: "model", app: "order_sheet" };
  for (const kind of KINDS) {
    for (const details of [{}, full, { problem: 3, at_stake_usd: "x", part: null }]) {
      const said = notice(line(kind, "a", undefined, details), () => "Stolen card", ORDER);
      for (const words of [said.text, kindName(kind)]) {
        assert.ok(words.length > 3, kind);
        assert.doesNotMatch(words, /_|!|undefined|null|NaN|·/, `${kind}: ${words}`);
      }
      assert.match(said.page, /^\/app/);
    }
  }
});

test("a waiting order says the problem and the money", () => {
  const said = notice(line("approval_needed", "a", undefined, { problem: "x", at_stake_usd: 891 }), () => "Stolen card", ORDER);
  assert.match(said.text, /^Stolen card, \$891.* at stake, needs your OK$/);
});

test("the kinds that ring are the server's", () => {
  const source = readFileSync(new URL("../../../api/app/schemas/record.py", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("NOTIFY_KINDS"), source.indexOf(")\n", source.indexOf("NOTIFY_KINDS: ") + 40));
  assert.deepEqual([...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]), [...NOTIFY_KINDS]);
});

test("guests are A visitor, members see names", () => {
  assert.equal(actorName(line("stop_pressed")), "A visitor");
  assert.equal(actorName({ actor: { kind: "member", name: "Priya", is_you: false } }), "Priya");
  assert.equal(actorName({ actor: { kind: "member", name: "Priya", is_you: true } }), "You");
});

test("live lines merge without repeats, muted and silent kinds, newest first, and are counted", () => {
  const stored = [line("fix_started", "1", "2026-12-21T10:00:00Z")];
  const live = [line("stop_pressed", "3", "2026-12-21T12:00:00Z"), line("order_checked", "4"), line("fix_started", "1"), line("part_up", "2", "2026-12-21T11:00:00Z")];
  const merged = mergeLines(stored, live, ["part_up"]);
  assert.deepEqual(merged.map((l) => l.id), ["3", "1"]);
  const list = { items: stored, unread: 7, seen_at: null };
  assert.equal(unreadCount(list, merged, null), 8);
  assert.equal(unreadCount(list, merged, "2026-12-21T11:30:00Z"), 1);
  assert.equal(unreadCount(null, [], null), 0);
});

test("a clinic reads about patients, and an account takes \"an\"", () => {
  const patient = { one: "patient", many: "patients" };
  assert.equal(notice(line("correction_learned"), () => "", patient).text, "A visitor corrected a patient, and it was saved as an example");
  assert.equal(notice(line("approval_needed"), () => "", patient).text, "A risky patient needs your OK");
  assert.equal(notice(line("order_checked"), () => "", { one: "account", many: "accounts" }).text, "An account was checked");
});

test("toasts wait behind the first three until dismissed, at most twenty", () => {
  const live = Array.from({ length: 30 }, (_, i) => line("fix_started", `f${30 - i}`));
  const waiting = toastLines(live, [], new Set()).map((l) => l.id);
  assert.equal(waiting.length, 20);
  assert.deepEqual(waiting.slice(0, 3), ["f30", "f29", "f28"]);
  assert.equal(toastLines(live, [], new Set(["f30"]))[0]?.id, "f29");
});

test("an error toast stays through 60 newer lines until it is dismissed", () => {
  const all = [line("part_down", "down", "2026-12-21T09:00:00Z"), ...Array.from({ length: 60 }, (_, i) => line("fix_started", `f${i}`, `2026-12-21T10:${String(i).padStart(2, "0")}:00Z`))];
  const state = all.reduce((held, data) => streamReducer(held, { type: "event", event: { event: "activity_added", data } }), initialStreamState);
  assert.equal(state.activity.length, 51);
  const waiting = toastLines(state.activity, [], new Set());
  assert.equal(waiting.length, 21);
  assert.equal(waiting.at(-1)?.id, "down");
  assert.ok(!toastLines(state.activity, [], new Set(["down"])).some((l) => l.id === "down"));
});

test("every kind that rings is in exactly one group, and a group's tick mutes or unmutes all of its own", () => {
  assert.deepEqual(NOTIFY_GROUPS.flatMap((group) => group.kinds).sort(), [...NOTIFY_KINDS].sort());
  assert.deepEqual(setMuted(["part_up", "gpu_started"], ["gpu_started", "gpu_stopped"], true), ["part_up"]);
  assert.deepEqual(setMuted(["part_up", "gpu_started"], ["gpu_started", "gpu_stopped"], false), ["part_up", "gpu_started", "gpu_stopped"]);
});

test("with a clock running ahead, a line after opening the bell is still unread", async () => {
  let seenAt: string | null = null;
  // The browser says 10:05; only the server's 10:00 is ever kept.
  await markRead(undefined, async () => ({ seen_at: "2026-12-21T10:00:00Z" }), (at) => (seenAt = at));
  assert.equal(unreadCount(null, [line("approval_needed", "n", "2026-12-21T10:01:00Z")], seenAt), 1);
});

test("a checked order says what was found, and an app goes by its name", () => {
  const said = (kind: ActivityLine["kind"], details: ActivityLine["details"]) =>
    notice({ ...line(kind), details }, () => "Likely to be returned", { one: "order", many: "orders" }).text;
  assert.equal(said("order_checked", { problem: "x", at_stake_usd: 120 }), "An order was checked: Likely to be returned, $120 at stake");
  assert.equal(said("order_checked", { at_stake_usd: 0 }), "An order was checked");
  assert.equal(said("delivery_failed", { app: "todo_list" }), "Could not send to To-do list");
});

test("a line that is not shown is not counted as unread either", () => {
  const item = (id: string, kind: string, at: string) => ({ id, kind, created_at: at }) as never;
  const list = { items: [item("a", "part_down", "2026-12-22T10:00:00Z"), item("b", "part_down", "2026-12-20T10:00:00Z")], unread: 1, seen_at: "2026-12-21T00:00:00Z" };
  const shown = withoutLines(list, () => false);
  assert.deepEqual([shown.items.length, shown.unread], [0, 0]);
  assert.equal(withoutLines({ ...list, seen_at: null, unread: 2 }, () => false).unread, 0);
  assert.equal(withoutLines(list, () => true).unread, 1);
});
