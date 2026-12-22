import assert from "node:assert/strict";
import { test } from "node:test";
import { builtFrom, columnFor, fitted, GROUPS, keyOf, MEASURES, PREPARED, piecesToCome, programFor, SHAPES, shapesFor, shortTitle, titleOf, type Built } from "./programs.ts";
import { annotate, queryString } from "./rows.ts";

const keys = <T extends object>(words: T) => Object.keys(words) as (keyof T)[];
const every: Built[] = keys(MEASURES).flatMap((measure) =>
  keys(GROUPS).flatMap((by) => shapesFor(measure, by).map((as) => ({ measure, by, as, column: by === "column" ? "plan.tier" : "" }))),
);

test("every chart the builder offers comes back from its address", () => {
  for (const choice of every) assert.deepEqual(builtFrom(keyOf(choice)), choice);
});

test("any choice is fitted to one that is offered", () => {
  for (const measure of keys(MEASURES))
    for (const by of keys(GROUPS))
      for (const as of keys(SHAPES)) {
        const fit = fitted({ measure, by, as, column: "" });
        assert.ok(shapesFor(measure, fit.by).includes(fit.as));
      }
});

test("an address that is no offered chart opens nothing", () => {
  for (const key of ["", "money", "built", "built.orders.time.bars", "built.certainty.problem.ring", "built.orders.column.bars", "built.orders.problem.bars.amount", "built.constructor.problem.bars"]) {
    assert.equal(builtFrom(key), null, key);
  }
});

test("no program holds a digit in a text, whatever a column is called", () => {
  for (const name of ["Address 2", "Ⅻ", "", 'He said "no"']) {
    const program = programFor({ measure: "orders", by: "column", column: "a_2", as: "bars" }, name);
    const title = titleOf({ measure: "orders", by: "column", column: "a_2", as: "bars" }, name);
    assert.ok(!/\p{N}/u.test(title), title);
    assert.ok(program.includes(JSON.stringify(title)));
  }
});

test("each prepared screen shows its own chart", () => {
  const shown = PREPARED.map((screen) => /main = (\w+)\(/.exec(screen.preview)?.[1]);
  assert.equal(new Set(shown).size, 6);
});

test("a piece is still to come until its line is written, a query is not a piece", () => {
  assert.equal(piecesToCome("root = Screen([a, b])\na = Bars(\"x\", q.rows)", ["b", "q"]), 1);
  // A query's name that ends in the missing piece's name says nothing about the piece.
  assert.equal(piecesToCome("root = Screen([list])\nbars = Bars(\"x\", toplist.rows)", ["toplist", "list"]), 1);
  assert.equal(piecesToCome("root = Screen([a])\npick = Choice($p, [])", ["$p"]), 0);
});

test("an unset variable is not sent to a tool", () => {
  assert.equal(queryString({ problem: null, status: "", limit: 0, sort: "newest" }), "?limit=0&sort=newest");
  assert.equal(queryString({ problem: undefined }), "");
});

test("rows carry what their query asked for", () => {
  assert.deepEqual(annotate("breakdown", { group_by: "status" }, [{ group: "a" }]), [{ group: "a", measure: "orders", by: "status", column: null }]);
  assert.deepEqual(annotate("totals", {}, [{ orders: 1 }]), [{ orders: 1 }]);
});

test("a title is never longer than the API keeps, and is cut between words", () => {
  const name = "how_satisfied_were_you_with_the_delivery_of_your_most_recent_order".replaceAll("_", " ");
  assert.equal(titleOf({ measure: "at_stake_usd", by: "column", column: "a", as: "bars" }, name), "Money at stake by the chosen column");
  const title = shortTitle(`${"which fixes ".repeat(10)}now`);
  assert.ok(title.length <= 80 && /(which|fixes)…$/.test(title), title);
  assert.equal(shortTitle("Short?"), "Short?");
});

test("each tool's rows come under a name of their own", () => {
  assert.match(programFor({ measure: "worth_usd", by: "time", column: "", as: "line" }), /\ntrend = Query\("trend"/);
  assert.match(programFor({ measure: "orders", by: "problem", column: "", as: "bars" }), /\ngroups = Query\("breakdown"/);
});

test("the column is the address's, else the last one chosen, else the first", () => {
  const columns = ["amount", "country", "region"];
  assert.equal(columnFor("country", "region", columns), "country");
  // Grouped otherwise for a while, the address has no column.
  assert.equal(columnFor("", "region", columns), "region");
  assert.equal(columnFor("gone", "also_gone", columns), "amount");
  assert.equal(columnFor("", "", []), "");
  // Before the columns are known the address is believed, so no query goes out without its column.
  assert.equal(columnFor("region", "", null), "region");
});
