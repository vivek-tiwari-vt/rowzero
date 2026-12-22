import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityLine, ActivityPage } from "../api/types.ts";
import { firstPage, mergePage, olderPage } from "./pages.ts";
import { wordsFor } from "../labels/index.ts";
import { noticeIn, wordsOfLine } from "./said.ts";

const said = (line: ActivityLine) => [noticeIn(line, wordsFor(line.workspace_slug ?? ""))];

/** Newest first, as the API answers. */
const page = (from: number, to: number, more: boolean) =>
  ({ items: Array.from({ length: from - to + 1 }, (_, i) => ({ id: String(from - i) })), next_before: more ? String(to) : null }) as unknown as ActivityPage;
const ids = (held: { lines: { id: string }[] }) => held.lines.map((line) => Number(line.id));

test("new lines go on top, once, and a gap drops what is held", () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 200; run++) {
    const size = 1 + random(8);
    const held = firstPage(page(100, 101 - size, true));
    const top = 100 + random(20);
    const next = mergePage(held, page(top, top - size + 1, true));
    assert.equal(new Set(ids(next)).size, next.lines.length);
    assert.equal(ids(next)[0], top);
    ids(next).reduce((before, id) => (assert.equal(id, before - 1), id));
    assert.equal(next.fresh.length, Math.min(top - 100, size));
  }
});

test("older lines go underneath and move the cursor", () => {
  const held = olderPage(firstPage(page(9, 7, true)), page(6, 4, false));
  assert.deepEqual(ids(held), [9, 8, 7, 6, 5, 4]);
  assert.equal(held.next, null);
});

test("a fine order is not said to have money at stake", () => {
  const line = (problem: string) => ({ id: "1", kind: "order_checked", workspace_slug: "fintech_checkout", created_at: "2026-12-21T00:00:00Z", actor: { kind: "system" }, details: { problem, at_stake_usd: 120 } }) as unknown as ActivityLine;
  assert.equal(said(line("legitimate"))[0].text, "An order was checked: Real order");
  assert.match(said(line("something_else"))[0].text, /at stake$/);
});

test("a line names its order, and a fine one that waits does not contradict itself", () => {
  const line = { id: "a", kind: "approval_needed", created_at: "2026-12-21T10:00:00Z", workspace_slug: "fintech_checkout", external_row_id: "row-168", actor: { kind: "system" }, details: { problem: "legitimate", at_stake_usd: 454 } } as never;
  const [notice] = said(line);
  assert.equal(notice.text, "Probably fine, but $454 at stake: needs your OK");
  assert.match(notice.order ?? "", / 168$/);
});

test("a private copy's line is said in its template's words", () => {
  const line = { id: "a", kind: "approval_needed", created_at: "2026-12-21T10:00:00Z", workspace_slug: "saas_churn_guard_ab12cd34", external_row_id: "row-168", actor: { kind: "system" }, details: { problem: "healthy_or_seasonal_dip", at_stake_usd: 454 } } as unknown as ActivityLine;
  const words = wordsOfLine(line, { slug: "other", words: wordsFor("other") }, [{ slug: line.workspace_slug!, industry_template: "saas_churn_guard" }]);
  const notice = noticeIn(line, words);
  assert.deepEqual([notice.order, notice.text], ["Customer 168", "Probably fine, but $454 at stake: needs your OK"]);
});
