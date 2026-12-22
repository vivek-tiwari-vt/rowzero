/** A stored or answered report, and everything the server says about it, in words a visitor can read. */

import type { ApiError } from "../api/errors.ts";
import type { Decision, ForensicBrief } from "../api/types.ts";
import { usd, utcStamp } from "../format.ts";
import { columnName, outcomeText, valueText, type IndustryWords } from "../labels/index.ts";
import { capital, format, spaced } from "../labels/text.ts";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isList = (value: unknown, ok: (item: Record<string, unknown>) => boolean): boolean => Array.isArray(value) && value.every((item) => isObject(item) && ok(item));
const hasTable = (item: Record<string, unknown>) => Array.isArray(item.columns) && Array.isArray(item.rows) && item.rows.every(Array.isArray) && typeof item.sql === "string";

/** A report stored on an order is untyped JSON; accept it only when everything the screen reads is there. */
export function parseBrief(report: unknown): ForensicBrief | null {
  if (!isObject(report)) return null;
  const ok =
    typeof report.headline === "string" &&
    typeof report.root_cause_synthesis === "string" &&
    typeof report.narrative_withheld === "boolean" &&
    typeof report.model === "string" &&
    isList(report.verified_metrics, (item) => typeof item.label === "string" && typeof item.formatted_value === "string" && hasTable(item)) &&
    isList(report.ledger, (item) => typeof item.metric_label === "string" && typeof item.elapsed_ms === "number" && hasTable(item)) &&
    isList(report.rejected_metrics, (item) => typeof item.label === "string" && typeof item.reason === "string") &&
    Array.isArray(report.ungrounded_numbers);
  return ok ? (report as unknown as ForensicBrief) : null;
}

/** The product's own columns in the tables a query reads (forensics_agent.py). */
const OWN_COLUMNS: Record<string, string> = {
  external_row_id: "Number",
  predicted_class: "Problem",
  assigned_label: "Problem",
  p_safe: "Chance it goes well",
  ood_score: "How unusual",
  is_ood: "Looks unusual",
  value_at_risk_usd: "At stake",
  execution_status: "Status",
  decided_at: "Checked at",
  anchor_source: "Example came from",
};

/** What a query measured, as the model named it, with stored names put in plain words. */
export function questionOf(words: IndustryWords, label: string): string {
  const plain = label.replace(/[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+/g, (name) => {
    const known = OWN_COLUMNS[name] ?? (Object.hasOwn(words.columns, name) ? words.columns[name]!.name : Object.hasOwn(words.problems, name) ? words.problems[name]!.name : null);
    return known === null ? name : known.charAt(0).toLowerCase() + known.slice(1);
  });
  return capital(spaced(plain.trim())) || "A look through the data";
}

/** A column the query made up, like "count(*)", has no name of its own. */
export const headingOf = (words: IndustryWords, column: string): string =>
  OWN_COLUMNS[column] ?? (column.includes("(") ? "Result" : columnName(words, column));

/** A cell of a query's result, in the business's words where it has them. */
export function cellWords(words: IndustryWords, column: string, cell: unknown): string {
  if (typeof cell === "string") {
    // An order's number is shown exactly as it is.
    if (column === "external_row_id") return cell;
    if (column === "decided_at") return utcStamp(cell);
    // An unknown status has no word and falls through.
    const status = column === "execution_status" ? outcomeText(words, cell as Decision["execution_status"]) : undefined;
    if (status) return status.word;
    if (Object.hasOwn(words.problems, cell)) return words.problems[cell]!.name;
  }
  if (column === "p_safe" && typeof cell === "number") return format(cell, "share", undefined);
  // A total or an average of a column is in that column's unit; a count is not.
  const said = valueText(words, /^(?:sum|avg|min|max|median)\((\w+)\)$/i.exec(column)?.[1] ?? column, cell);
  // Proof of a number shows it to the cent; the rest of the app rounds.
  return typeof cell === "number" && !Number.isInteger(cell) && said.includes("$") ? usd(cell, 2) : said;
}

export function rejectedReason(reason: string): string {
  if (reason.startsWith("No query")) return "It pointed to a lookup that never ran.";
  if (reason.startsWith("The value does not appear")) return "The lookup it pointed to does not give this number.";
  return "It could not be checked.";
}

export const NOT_CONNECTED = "The AI is not connected, so no report can be written now. It works once the Nebius key is set.";

export function failureWords({ status, detail, retryAfterS }: Pick<ApiError, "status" | "detail" | "retryAfterS">): string {
  if (status === 429) return `Too many reports were asked for. ${retryAfterS ? `Try again in ${retryAfterS} s.` : "Wait a moment, then try again."}`;
  if (status === 503) return "The AI did not answer. Try again in a moment.";
  if (status === 502) return "The answer the AI gave could not be read. Try again.";
  if (status === 0) return "No answer came back. The AI may have taken too long, or the service cannot be reached. Try again.";
  if (status === 404) return "What it was asked about is no longer there.";
  if (status === 403) return detail;
  return "The report could not be written. Try again.";
}

/** "nvidia/nemotron-3-5-super-vl" read as "NVIDIA Nemotron 3.5 Super VL". */
export function modelName(id: string): string {
  const name = id
    .slice(id.lastIndexOf("/") + 1)
    .replace(/(?<=\d)[-_](?=\d(?!\d))/g, ".")
    .split(/[-_]/)
    .map((word) => (word.toLowerCase() === "vl" ? "VL" : capital(word)))
    .join(" ");
  return /nemotron/i.test(id) ? `NVIDIA ${name}` : name;
}

/** What each sample business's picture is (datasets/templates/template_specs.py); the file name starts with it. */
const PHOTOS: Record<string, string> = {
  fintech_checkout: "a checkout risk alert, with the values written out",
  supply_chain_tariff: "a chart of the temperature logged in the cold chain, with its limit",
  clinical_readmission: "a chart of the weight change since discharge, with its limit",
  saas_churn_guard: "a chart of the share of calls that failed, with its limit",
  nebius_gpu_finops: "a chart of the graphics card memory in use, with its limit",
  cnc_yield_guard: "a picture of how the spindle shook over time, by pitch",
};

export function photoWords(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  const found = Object.entries(PHOTOS).find(([slug]) => file.startsWith(`${slug}_`));
  return found ? found[1] : "a picture attached to it";
}
