/** The rows behind a number as the table shows them. */

import type { VerifiedMetric } from "../api/types.ts";
import type { IndustryWords } from "../labels/index.ts";
import { holdingFirst, holds } from "./numbers.ts";
import { cellWords, headingOf } from "./words.ts";

const SHOWN = 6;
const FIGURE = /(\d[\d,]*)(\.\d+)?/;
const decimalsOf = (text: string) => (FIGURE.exec(text)?.[2]?.length ?? 1) - 1;

/** docs/03 11.2.3: the figures of a column show the same number of decimals. */
function evened(texts: string[]): string[] {
  // Money keeps its own cents: large amounts are already rounded, and ".00" would claim they are not.
  const most = texts.some((text) => text.includes("$")) ? 0 : Math.max(0, ...texts.map(decimalsOf));
  return texts.map((text) =>
    most === 0 ? text : text.replace(FIGURE, (_, whole: string, fraction = ".") => whole + fraction.padEnd(most + 1, "0")),
  );
}

export function tableOf(words: IndustryWords, metric: VerifiedMetric, number: string) {
  const rows = holdingFirst(metric.rows, number).slice(0, SHOWN);
  const columns = metric.columns.map((column, at) => {
    const cells = rows.map((row) => row[at]);
    const isFigures = cells.some((cell) => typeof cell === "number") && cells.every((cell) => cell === null || typeof cell === "number");
    const said = cells.map((cell) => cellWords(words, column, cell));
    return {
      // Two columns of a query may share a name.
      key: `${at}-${column}`,
      label: headingOf(words, column),
      // One figure alone has nothing to line up with.
      align: isFigures && metric.columns.length > 1 ? ("right" as const) : ("left" as const),
      texts: isFigures ? evened(said) : said,
    };
  });
  return {
    columns,
    // The first row is the one that holds the number, if any does.
    rows: rows.map((row, y) => columns.map(({ key, align, texts }, x) => ({ key, align, text: texts[y]!, isIt: y === 0 && holds(number, row[x]) }))),
    total: metric.rows.length,
  };
}
