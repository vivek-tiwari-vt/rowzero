import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { actorName, kindName, markRead, mergeLines, notice, NOTIFY_KINDS, toastLines, unreadCount } from "./activity.ts";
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
  assert.equal(notice(line("correction_learned"), () => "", patient).text, "A visitor corrected a patient, and it learned from it");
  assert.equal(notice(line("approval_needed"), () => "", patient).text, "A risky patient needs your OK");
  assert.equal(notice(line("order_checked"), () => "", { one: "account", many: "accounts" }).text, "An account was checked");
});

test("a toast pushed out or dismissed never brings an older one back", () => {
  const live = Array.from({ length: 12 }, (_, i) => line("fix_started", `f${12 - i}`));
  const shown = toastLines(live, [], new Set()).map((l) => l.id);
  assert.deepEqual(shown, ["f12", "f11", "f10"]);
  assert.deepEqual(toastLines(live, [], new Set(shown)), []);
});

test("with a clock running ahead, a line after opening the bell is still unread", async () => {
  let seenAt: string | null = null;
  // The browser says 10:05; only the server's 10:00 is ever kept.
  await markRead(undefined, async () => ({ seen_at: "2026-12-21T10:00:00Z" }), (at) => (seenAt = at));
  assert.equal(unreadCount(null, [line("approval_needed", "n", "2026-12-21T10:01:00Z")], seenAt), 1);
});
