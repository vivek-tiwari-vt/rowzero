/** The two sample tables of "Add your data" (scripts/make-samples.mjs), with every question already answered. */
import { NAME_MAX, reduce, slugify, type Cell, type Draft } from "./connectDraft.ts";

interface Preset {
  name: string;
  target: string;
  valueColumn: string;
  /** Column a fix can change, and what each choice costs in dollars. */
  levers: Record<string, Record<string, string>>;
  /** The outcome that needs nothing, and what each means. */
  safe: string;
  meanings: Record<string, string>;
  descriptions: Record<string, string>;
  policy: string;
}

export interface SampleTable {
  path: string;
  name: string;
  asks: string;
  /** Some columns of the file's first rows, for the small picture. */
  head: readonly string[];
  rows: readonly (readonly Cell[])[];
  preset: Preset;
}

export const SAMPLE_TABLES: readonly SampleTable[] = [
  {
    path: "/samples/bakery_deliveries.csv",
    name: "A bakery’s deliveries",
    asks: "Will this delivery be late?",
    head: ["weather", "van", "boxes", "outcome"],
    rows: [
      ["Dry", "Cargo bike", 32, "Late"],
      ["Rain", "Cargo bike", 37, "Late"],
      ["Dry", "Cargo bike", 5, "On time"],
    ],
    preset: {
      name: "Bakery deliveries",
      target: "outcome",
      valueColumn: "order_value_usd",
      levers: { van: { "Cargo bike": "0", "Small van": "6", "Large van": "14" }, leaves: { Early: "5", Usual: "0" } },
      safe: "On time",
      meanings: { "On time": "It arrived when promised.", Late: "It arrived after the promised time." },
      descriptions: { route: "Where the delivery goes", leaves: "When it sets off", boxes: "Boxes on board", order_value_usd: "What the order is worth" },
      policy: "A delivery may be late: Rain on a Cargo bike; the Ring road when it leaves at the Usual time; boxes above 24 without the Large van.",
    },
  },
  {
    path: "/samples/workshop_bookings.csv",
    name: "A workshop’s bookings",
    asks: "Will this person turn up?",
    head: ["workshop", "days_ahead", "deposit", "outcome"],
    rows: [
      ["Weaving", 9, "Paid", "Came"],
      ["Pottery", 22, "Not paid", "No-show"],
      ["Weaving", 41, "Paid", "Came"],
    ],
    preset: {
      name: "Workshop bookings",
      target: "outcome",
      valueColumn: "price_usd",
      levers: { deposit: { "Not paid": "0", Paid: "2" }, reminder: { "Not sent": "0", Email: "0.1", Text: "0.5" } },
      safe: "Came",
      meanings: { Came: "They turned up.", "No-show": "The place stayed empty." },
      descriptions: { days_ahead: "Days between booking and the class", past_visits: "Classes they came to before", price_usd: "Price of the place" },
      policy: "A booking may be a no-show: deposit Not paid and days_ahead above 14; past_visits below 1 with reminder Not sent.",
    },
  },
];

/** The preset's name, numbered if this visitor already has one. */
export function freeName(name: string, taken: readonly string[]): string {
  let candidate = name;
  for (let number = 2; taken.includes(slugify(candidate)); number += 1) candidate = `${name} ${number}`.slice(0, NAME_MAX);
  return candidate;
}

/** A freshly read sample with its answers filled in, through the same steps a person takes, so nothing skips a check. */
export function withPreset(loaded: Draft, preset: Preset, taken: readonly string[]): Draft {
  let draft = reduce(loaded, { type: "target", column: preset.target });
  draft = reduce(draft, { type: "value", column: preset.valueColumn });
  for (const [column, costs] of Object.entries(preset.levers)) {
    draft = reduce(draft, { type: "lever", column });
    for (const [value, text] of Object.entries(costs)) draft = reduce(draft, { type: "cost", column, value, text });
  }
  for (const item of draft.classes) draft = reduce(draft, { type: "class", id: item.id, patch: { safe: item.name === preset.safe, meaning: preset.meanings[item.name] ?? "" } });
  for (const [column, text] of Object.entries(preset.descriptions)) draft = reduce(draft, { type: "describe", column, text });
  draft = reduce(draft, { type: "policy", text: preset.policy });
  return reduce(draft, { type: "name", text: freeName(preset.name, taken) });
}
