/**
 * The fourteen pieces a written screen may use: names, arguments in order, and what the model is told. No piece takes a
 * number, so every figure comes from rows. Plain TypeScript: scripts/make-screen-files.mjs reads it too.
 */
import { markReactive } from "@openuidev/lang-core";
import { z } from "zod/v4";

const title = z.string();
/** Optional, so a piece holds its place while its query line is still to be written. */
const rows = z.array(z.record(z.string(), z.unknown())).optional();
const children = z.array(z.any());
/** One object for each piece: the library writes the piece's name on it, so a shared one keeps only the last name. */
const charted = () => z.object({ title, rows });
const variable = z.string().nullable();
markReactive(variable);

export const PIECES = {
  Screen: { props: z.object({ children }), description: "The whole screen: its parts from top to bottom. Only as root." },
  Section: { props: z.object({ title, children }), description: "A named part of the screen." },
  Row: { props: z.object({ children }), description: "Two or three pieces side by side." },
  Figure: {
    props: z.object({ title, rows, measure: z.enum(["orders", "at_stake_usd", "worth_usd", "cost_usd", "certainty", "check_ms"]) }),
    description: "One big figure from the rows of a totals query.",
  },
  Bars: { props: charted(), description: "Ranked bars from the rows of a breakdown query." },
  Ring: { props: charted(), description: "Shares of a whole from the rows of a breakdown query whose measure is orders, at_stake_usd, worth_usd or cost_usd." },
  Trend: { props: charted(), description: "A line over time from the rows of a trend query." },
  HeatGrid: { props: charted(), description: "A grid of problems by what happened to the orders, from the rows of an orders query." },
  Dots: { props: charted(), description: "One dot each, chance of trouble against money at stake, from the rows of an orders query." },
  Spread: { props: charted(), description: "How certain the answers were, from the rows of an orders query." },
  Table: { props: charted(), description: "The values of any query's rows as a table." },
  OrderList: { props: charted(), description: "A list that can be opened, from the rows of an orders query." },
  Note: { props: z.object({ text: z.string() }), description: "A short sentence without figures." },
  Choice: {
    props: z.object({ value: variable, options: z.array(z.string()) }),
    description: "A filter: the chosen text is put in the $variable, and queries that use it are asked again. Options are texts, or the group column of a breakdown's rows.",
  },
};

export type PieceName = keyof typeof PIECES;
export type Props<Name extends PieceName> = z.infer<(typeof PIECES)[Name]["props"]>;
