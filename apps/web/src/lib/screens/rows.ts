/** The rows of the read-only tools, as the pieces of a written screen get them. */

export type Row = Readonly<Record<string, unknown>>;

/** As QUERY_TOOLS in the API. */
export const TOOLS = ["orders", "breakdown", "trend", "totals", "steps"] as const;
export type Tool = (typeof TOOLS)[number];

/** An unset $variable is null or "": it is left out, so the tool does not filter by it. */
export function queryString(args: Readonly<Record<string, unknown>>): string {
  const set = Object.entries(args).filter(([, value]) => value !== null && value !== undefined && value !== "");
  const query = new URLSearchParams(set.map(([key, value]) => [key, String(value)])).toString();
  return query ? `?${query}` : "";
}

/**
 * Rows do not say what their figures are; only the query does. It is written on each, so a piece never takes a unit
 * from the model. It stays on the rows through @Sort and @Filter.
 */
export function annotate(tool: string, args: Readonly<Record<string, unknown>>, rows: readonly Row[]): Row[] {
  const said: Record<string, unknown> =
    tool === "breakdown"
      ? { measure: args.measure || "orders", by: args.group_by || "problem", column: args.column ?? null }
      : tool === "trend"
        ? { measure: args.measure || "orders" }
        : tool === "orders"
          ? { sort: args.sort || "newest" }
          : {};
  return rows.map((row) => ({ ...row, ...said }));
}
