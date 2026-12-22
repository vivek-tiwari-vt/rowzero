import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ColumnProfile } from "./api/types.ts";
import { checkLaunch, checkSchema, fromIngest } from "./connectDraft.ts";
import { SAMPLE_TABLES, withPreset } from "./connectDraftSamples.ts";

type Line = Record<string, string | number>;

/** The words pandas, which reads the file on the server, takes for an empty cell (pandas._libs.parsers.STR_NA_VALUES). */
const EMPTY_WORDS = new Set(["", "#N/A", "#N/A N/A", "#NA", "-1.#IND", "-1.#QNAN", "-NaN", "-nan", "1.#IND", "1.#QNAN", "<NA>", "N/A", "NA", "NULL", "NaN", "None", "n/a", "nan", "null"]);

function read(path: string): Line[] {
  const [head, ...rows] = readFileSync(new URL(`../../public${path}`, import.meta.url), "utf8").trim().split("\n").map((line) => line.split(","));
  return rows.map((cells) => Object.fromEntries(head!.flatMap((name, at) => (EMPTY_WORDS.has(cells[at]!) ? [] : [[name, Number.isNaN(Number(cells[at])) ? cells[at]! : Number(cells[at])]]))));
}

/** As the server profiles it: a column with few values lists them and can be a lever. */
function profile(rows: readonly Line[]): ColumnProfile[] {
  return Object.keys(rows[0]!).map((name) => {
    const values = [...new Set(rows.flatMap((row) => row[name] ?? []))];
    const numeric = typeof values[0] === "number";
    return { name, kind: numeric ? "numeric" : "categorical", null_rate: 0, cardinality: values.length, pii_kind: null, pii_masked: false, lever_candidate: values.length >= 2 && values.length <= 8, values: values.length <= 50 ? values : [], description: "" };
  });
}

test("each sample draws the first rows of its file, and its answers pass both checks", () => {
  for (const sample of SAMPLE_TABLES) {
    const rows = read(sample.path);
    assert.equal(rows.length, 200);
    assert.ok(rows.every((row) => Object.keys(row).length === Object.keys(rows[0]!).length), `${sample.path} has a cell the server reads as empty`);
    assert.deepEqual(rows.slice(0, 3).map((row) => sample.head.map((name) => row[name])), sample.rows);
    const loaded = fromIngest({ kind: "table", schema_profile: { row_count: rows.length, columns: profile(rows) }, lever_candidates: [], sample_rows: rows.slice(0, 20), draft: null }, new File([], "a.csv"))!;
    const draft = withPreset(loaded, sample.preset, []);
    assert.equal(checkSchema(draft), null);
    assert.equal(checkLaunch(draft, []), null);
    assert.equal(withPreset(loaded, sample.preset, [draft.name.toLowerCase().replace(" ", "_")]).name, `${sample.preset.name} 2`);
  }
});

test("each table holds the pattern its rule describes", () => {
  const share = (rows: Line[], bad: string) => rows.filter((row) => row.outcome === bad).length / rows.length;
  const check = (path: string, bad: string, isHard: (row: Line) => boolean) => {
    const rows = read(path);
    assert.ok(share(rows.filter(isHard), bad) > 0.75, path);
    assert.ok(share(rows.filter((row) => !isHard(row)), bad) < 0.15, path);
  };
  check(SAMPLE_TABLES[0]!.path, "Late", (row) => (row.weather === "Rain" && row.van === "Cargo bike") || (row.route === "Ring road" && row.leaves === "Usual") || (Number(row.boxes) > 24 && row.van !== "Large van"));
  check(SAMPLE_TABLES[1]!.path, "No-show", (row) => (row.deposit === "Not paid" && Number(row.days_ahead) > 14) || (row.past_visits === 0 && row.reminder === "Not sent"));
});
