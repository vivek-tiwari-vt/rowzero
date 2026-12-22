// Writes what the API needs to know about the web's screen pieces, into apps/api/app/prompts: run
// `node scripts/make-screen-files.mjs` after changing a piece or a prepared screen. src/lib/screens/files.test.ts
// fails while the files differ. No network: the prompt is put together locally.
import { readFileSync, writeFileSync } from "node:fs";
import { createLibrary, createParser, defineComponent, generateSystemPrompt } from "@openuidev/lang-core";
import { PIECES } from "../src/components/ask/openui/pieces.ts";
import { GROUPS, keyOf, MEASURES, PREPARED, programFor, SHAPES, shapesFor } from "../src/lib/screens/programs.ts";
import { TOOLS } from "../src/lib/screens/rows.ts";

/** The built-in functions the server's check knows. It accepts any name listed, so a new one is a decision. */
const FUNCTIONS = ["Count", "First", "Last", "Sum", "Avg", "Min", "Max", "Sort", "Filter", "Round", "Abs", "Floor", "Ceil", "Each"];

const library = createLibrary({
  root: "Screen",
  components: Object.entries(PIECES).map(([name, piece]) => defineComponent({ name, ...piece, component: null })),
});

// Queries, $variables and actions are switched off: the generated text says things about them that the check refuses.
const generated = generateSystemPrompt({
  library: library.toSpec(),
  promptOptions: {
    preamble: "You write one screen in OpenUI Lang. Answer with the program only: no prose, no markdown.",
    toolCalls: false,
    bindings: false,
    builtinFunctions: true,
  },
});

/** Takes sentences the check contradicts out of the generated text, and fails when one is gone. */
function without(text, sentences) {
  return sentences.reduce((left, sentence) => {
    if (!left.includes(sentence)) throw new Error(`The generated prompt no longer says: ${sentence}`);
    return left.replace(sentence, "");
  }, text);
}

const prompt = without(generated, [
  "numbers, ",
  "## Important Rules\n",
  "- Choose components that best represent the content (tables for comparisons, charts for trends, forms for input, etc.)\n",
  "`@Round(@Avg(data.rows.score), 1)`, ",
  "Use @-prefixed built-in functions (@Count, @Sum, @Avg, @Min, @Max, @Round) on data. Do NOT hardcode computed values.\n",
  "`@Count(@Filter(data.rows, \"field\", \"==\", \"val\"))` for KPIs/chart values, ",
  "Array pluck: `data.rows.field` extracts a field from every row → use with @Sum, @Avg, charts, tables.\n",
]);

const QUERIES = `## Figures come from queries

No piece takes a number. A total is Figure(title, totals.rows, "measure"). A chart takes a query's rows; functions only
filter or sort rows, or pick the texts of one column.
\`data = Query("breakdown", {group_by: "problem"}, {rows: []})\`, then give \`data.rows\` to a piece.
Tools: orders (sort, limit), breakdown (measure, group_by, column), trend (measure, points), totals, steps (hours).
orders, breakdown, trend and totals also filter by problem, status and min_at_stake_usd.
measure: orders, at_stake_usd, worth_usd, cost_usd, certainty, check_ms. group_by: problem, status, fix, column.
A $variable may stand for a parameter: \`$problem = null\`, \`pick = Choice($problem, found.rows.group)\`.

## Example

root = Screen([top])
top = Section("What costs the most", [bars])
bars = Bars("Money at stake by problem", cost.rows)
cost = Query("breakdown", {measure: "at_stake_usd", group_by: "problem"}, {rows: []})
`;

/** Every chart the builder offers, with one column standing in for any column. */
const built = Object.keys(MEASURES).flatMap((measure) =>
  Object.keys(GROUPS).flatMap((by) =>
    shapesFor(measure, by).map((as) => ({ measure, by, as, column: by === "column" ? "amount" : "" })),
  ),
);
if (built.some((choice) => !(choice.as in SHAPES))) throw new Error("A shape without words.");

const samples = Object.fromEntries([
  ...PREPARED.flatMap((screen) => [[screen.key, screen.program], [`${screen.key}.preview`, screen.preview]]),
  ...built.map((choice) => [keyOf(choice), programFor(choice, "Amount")]),
]);
// The server's check compares names and text; only the library's own parser says whether the web can draw them.
const parser = createParser(library.toJSONSchema(), "Screen");
for (const [name, program] of Object.entries(samples)) {
  const { errors } = parser.parse(program).meta;
  if (errors.length) throw new Error(`${name} cannot be drawn: ${errors.map((error) => error.message).join("; ")}`);
}

export const FILES = {
  "screen_words.json": `${JSON.stringify({ components: Object.keys(library.components), tools: TOOLS, functions: FUNCTIONS }, null, 2)}\n`,
  "screen_writer.txt": `${prompt.trimEnd()}\n\n${QUERIES}`,
  "screen_samples.json": `${JSON.stringify(samples, null, 2)}\n`,
};

export const fileUrl = (name) => new URL(`../../api/app/prompts/${name}`, import.meta.url);
export const stored = (name) => readFileSync(fileUrl(name), "utf8");

for (const name of FUNCTIONS) if (!prompt.includes(`@${name}(`)) throw new Error(`The language no longer has @${name}.`);
if (process.argv[1]?.endsWith("make-screen-files.mjs")) for (const [name, text] of Object.entries(FILES)) writeFileSync(fileUrl(name), text);
