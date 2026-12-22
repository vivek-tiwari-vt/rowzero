import assert from "node:assert/strict";
import { test } from "node:test";
import type { IngestResponse } from "./api/types.ts";
import {
  EMPTY,
  buildCreate,
  classNamesFromFile,
  checkFile,
  readyText,
  checkLaunch,
  checkSchema,
  errorHome,
  fromIngest,
  parseOption,
  reduce,
  slugify,
  type Draft,
} from "./connectDraft.ts";

const column = (name: string, kind: string, extra: object = {}) => ({
  name, kind, null_rate: 0, cardinality: 3, pii_kind: null, pii_masked: false, lever_candidate: false, description: "", ...extra,
});

const table = (): Draft => {
  const response = {
    kind: "table",
    schema_profile: {
      row_count: 120,
      columns: [
        column("ticket_id", "id"),
        column("contact", "categorical", { pii_kind: "email", pii_masked: true }),
        column("amount_usd", "numeric"),
        column("channel", "categorical", { lever_candidate: true, cardinality: 2, values: ["chat", "phone"] }),
        column("queue", "categorical", { lever_candidate: true, cardinality: 2, values: ["standard", "express", "vip"] }),
        column("outcome", "categorical", { cardinality: 2, values: ["resolve", "escalate"] }),
      ],
    },
    lever_candidates: ["channel", "queue"],
    sample_rows: [
      { ticket_id: "T-1", contact: "<email:ab12>", amount_usd: 50, channel: "chat", queue: "standard", outcome: "resolve" },
      { ticket_id: "T-2", contact: "<email:cd34>", amount_usd: 90, channel: "phone", queue: "express", outcome: "escalate" },
    ],
  } as IngestResponse;
  const draft = fromIngest(response, new File(["x"], "orders.csv"));
  assert.ok(draft);
  return draft;
};

const image = (): Draft => {
  const response = {
    kind: "image",
    draft: {
      description: "A table.",
      columns: { shipment_id: "Reference", value_usd: "Declared value", contact: "Broker", status: "Outcome" },
      target_column: "status",
      class_descriptions: { on_time: "Cleared", hold: "Held" },
      sample_rows: [
        { shipment_id: "S-1", value_usd: 10, contact: "<email:aa>", status: "on_time" },
        { shipment_id: "S-2", value_usd: 20, contact: "<email:bb>", status: "hold" },
        { shipment_id: "S-3", value_usd: 30, contact: "<email:cc>", status: null },
      ],
      natural_language_policy: "Hold above 25.",
      model: "m",
      usage: { calls: 1, prompt_tokens: 1, completion_tokens: 1 },
    },
  } as IngestResponse;
  const draft = fromIngest(response, new File(["x"], "s.png"));
  assert.ok(draft);
  return draft;
};

test("a table loads with the schema the API profiled and no choice made for the visitor", () => {
  const draft = table();
  assert.equal(draft.kind, "table");
  assert.equal(draft.rowCount, 120);
  assert.equal(draft.target, null);
  assert.equal(draft.valueColumn, null);
  assert.equal(checkSchema(draft), "Choose the column it should work out.");
});

test("choosing the target reads the classes from the profiled values, read-only; no values falls back to the rows and drops a clashing lever", () => {
  let draft = reduce(table(), { type: "lever", column: "channel" });
  assert.deepEqual(Object.keys(draft.levers), ["channel"]);
  draft = reduce(draft, { type: "target", column: "channel" });
  assert.deepEqual(draft.levers, {});
  draft = reduce(draft, { type: "target", column: "outcome" });
  assert.deepEqual(draft.classes.map((item) => item.name), ["resolve", "escalate"]);
  assert.equal(classNamesFromFile(draft), true);
  const bare = reduce(table(), { type: "target", column: "ticket_id" });
  assert.equal(classNamesFromFile(bare), false);
  assert.deepEqual(bare.classes.map((item) => item.name), ["T-1", "T-2"]);
});

test("lever options come from the sample rows, at most four levers, only candidates", () => {
  let draft = reduce(table(), { type: "target", column: "outcome" });
  draft = reduce(draft, { type: "lever", column: "amount_usd" });
  assert.deepEqual(draft.levers, {});
  draft = reduce(draft, { type: "lever", column: "queue" });
  assert.deepEqual(draft.levers.queue?.map((option) => option.value), ["standard", "express", "vip"]);
  draft = reduce(draft, { type: "option", column: "queue", value: "priority" });
  draft = reduce(draft, { type: "option", column: "queue", value: "priority" });
  assert.equal(draft.levers.queue?.length, 4);
  assert.equal(parseOption("numeric", " 12.5 "), 12.5);
  assert.equal(parseOption("numeric", "abc"), null);
  assert.equal(parseOption("categorical", " fast "), "fast");
});

test("the schema step mirrors the API: numeric value column, a lever with two options and parseable costs", () => {
  let draft = reduce(table(), { type: "target", column: "outcome" });
  draft = reduce(draft, { type: "value", column: "channel" });
  assert.equal(checkSchema(draft), "The money column must hold numbers.");
  draft = reduce(draft, { type: "value", column: "amount_usd" });
  assert.equal(checkSchema(draft), "Mark at least 1 column that a fix can change.");
  draft = reduce(draft, { type: "lever", column: "queue" });
  assert.equal(checkSchema(draft), null);
  draft = reduce(draft, { type: "cost", column: "queue", value: "express", text: "oops" });
  assert.equal(checkSchema(draft), "Check the cost of queue express.");
});

test("a table is created from its file with levers priced in dollars", () => {
  let draft = reduce(table(), { type: "target", column: "outcome" });
  draft = reduce(draft, { type: "value", column: "amount_usd" });
  draft = reduce(draft, { type: "lever", column: "queue" });
  draft = reduce(draft, { type: "cost", column: "queue", value: "express", text: "$1,200" });
  draft = reduce(draft, { type: "name", text: "Support desk" });
  draft = reduce(draft, { type: "policy", text: " Escalate big tickets. " });
  draft = reduce(draft, { type: "class", id: 1, patch: { safe: true, meaning: "Closed" } });
  assert.equal(checkLaunch(draft, []), null);
  const { config, file } = buildCreate(draft);
  assert.equal(file?.name, "orders.csv");
  assert.equal(config.rows, undefined);
  assert.equal(config.slug, "support_desk");
  assert.deepEqual(config.safe_classes, ["resolve"]);
  assert.deepEqual(config.class_descriptions, { resolve: "Closed", escalate: "" });
  assert.deepEqual(config.controllable_levers[0]?.options.map((option) => option.direct_cost_usd), [0, 1200, 0]);
  assert.equal(config.natural_language_policy, "Escalate big tickets.");
});

test("an image draft is prefilled, masked columns are flagged and tagged rows become the JSON rows", () => {
  let draft = image();
  assert.equal(draft.target, "status");
  assert.equal(draft.policy, "Hold above 25.");
  assert.equal(draft.columns.find((item) => item.name === "contact")?.pii_masked, true);
  assert.equal(draft.columns.find((item) => item.name === "value_usd")?.kind, "numeric");
  assert.equal(draft.columns.find((item) => item.name === "status")?.description, "Outcome");
  assert.deepEqual(draft.tags, { 0: 1, 1: 2 });
  draft = reduce(draft, { type: "value", column: "value_usd" });
  draft = reduce(draft, { type: "name", text: "Shipments" });
  draft = reduce(draft, { type: "class", id: 1, patch: { safe: true } });
  assert.equal(checkLaunch(draft, []), null);
  draft = reduce(draft, { type: "tag", row: 1, classId: null });
  assert.equal(checkLaunch(draft, []), "Say the outcome of at least 2 rows.");
  draft = reduce(draft, { type: "tag", row: 2, classId: 2 });
  const { config, file } = buildCreate(draft);
  assert.equal(file, undefined);
  assert.deepEqual(config.rows?.map((row) => row.status), ["on_time", null, "hold"]);
  assert.equal(config.column_descriptions.shipment_id, "Reference");
});

test("removing a class untags its rows; names must be unique and one class safe", () => {
  let draft = reduce(image(), { type: "removeClass", id: 2 });
  assert.deepEqual(draft.tags, { 0: 1 });
  draft = reduce(draft, { type: "name", text: "Shipments" });
  assert.equal(checkLaunch(draft, []), "Describe at least 2 kinds of outcome.");
  draft = reduce(draft, { type: "addClass" });
  draft = reduce(draft, { type: "class", id: 2, patch: { name: "on_time" } });
  assert.equal(checkLaunch(draft, []), "Outcome names must be different.");
});

test("names become slugs the API accepts, and a taken slug is caught before the call", () => {
  assert.equal(slugify("  Support Desk #2 "), "support_desk_2");
  assert.equal(slugify("a".repeat(60)).length, 40);
  let draft = reduce(EMPTY, { type: "name", text: "42" });
  assert.equal(checkLaunch(draft, []), "Start the name with a letter and use at least three letters or digits.");
  draft = reduce(draft, { type: "name", text: "Support desk" });
  assert.match(checkLaunch(draft, ["support_desk"]) ?? "", /name is taken/);
});

test("files are checked against the API's size limits before upload", () => {
  assert.equal(checkFile({ name: "a.csv", size: 10, type: "text/csv" }), null);
  assert.equal(checkFile({ name: "a.png", size: 4 * 1024 * 1024, type: "image/png" }), null);
  assert.match(checkFile({ name: "a.png", size: 4 * 1024 * 1024 + 1, type: "image/png" }) ?? "", /at most 4 MB/);
  assert.match(checkFile({ name: "a.csv", size: 11 * 1024 * 1024, type: "" }) ?? "", /at most 10 MB/);
  assert.match(checkFile({ name: "a.gif", size: 1, type: "image/gif" }) ?? "", /not a CSV/);
});

test("a failed launch is shown where it belongs", () => {
  assert.equal(errorHome({ status: 409, detail: "A workspace with the slug 'x' already exists." }), "name");
  assert.equal(errorHome({ status: 422, detail: "slug: String should match pattern" }), "name");
  assert.equal(errorHome({ status: 422, detail: "The value-at-risk column 'a' must be a numeric column of the data." }), "schema");
  assert.equal(errorHome({ status: 422, detail: "At least 2 rows need a value in 'o'" }), "launch");
});

test("what a column means can be written, and goes with the business", () => {
  const draft = reduce(table(), { type: "describe", column: "queue", text: "Which line it waits in" });
  assert.equal(buildCreate(draft).config.column_descriptions.queue, "Which line it waits in");
});

test("the end screen accounts for every row and promises none that will not come", () => {
  const made = (validation_rows: number, stream_rows: number, rows_dropped = 0) =>
    ({ workspace: { name: "Bakery" }, anchors_created: 32, validation_rows, stream_rows, rows_dropped }) as Parameters<typeof readyText>[0];
  assert.equal(readyText(made(40, 128), true), "It learnt from 32 rows of Bakery and keeps 40 to try itself out on. Now it checks the remaining 128, one by one.");
  assert.equal(readyText(made(28, 0), true), "It learnt from 32 rows of Bakery and keeps 28 to try itself out on. Every row was used for that, so new orders appear as they come in.");
  assert.equal(readyText(made(0, 5), false), "It learnt from 32 rows of Bakery.");
  assert.equal(readyText(made(40, 500, 9), true), "It learnt from 32 rows of Bakery and keeps 40 to try itself out on. Now it checks 500, one by one.");
  assert.match(checkFile({ name: "a.png", size: 10, type: "image/png" }, true) ?? "", /not connected/);
  assert.equal(checkFile({ name: "a.csv", size: 10, type: "text/csv" }, true), null);
});
