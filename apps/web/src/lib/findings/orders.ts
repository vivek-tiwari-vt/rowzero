import type { Insights } from "../api/types.ts";
import { atRisk, fromPoint } from "../arrivals.ts";
import { usd } from "../format.ts";
import { inSentence } from "../orders/change.ts";

const many = (count: number, noun: { one: string; many: string }) => `${count.toLocaleString("en-US")} ${count === 1 ? noun.one : noun.many}`;

/** Title of "every order by money and risk": the same count and money as on Home. */
export function riskFinding(points: Insights["points"], noun: { one: string; many: string }): string {
  if (points.length === 0) return `No ${noun.many} yet`;
  const risk = atRisk(points.map(fromPoint));
  if (risk.orders === 0) return `None of ${many(points.length, noun)} may go wrong`;
  return `${risk.orders.toLocaleString("en-US")} of ${many(points.length, noun)} may go wrong, with ${usd(risk.atStake)} at stake`;
}

/** Title of "what kind of trouble". `chosen` is how many orders the rows were counted over, when not all of them. */
export function troubleFinding(rows: readonly { name: string; orders: number }[], noun: { one: string; many: string }, chosen?: number): string {
  if (chosen === undefined) return allTrouble(rows, noun);
  if (!rows.some((row) => row.orders > 0)) return `Nothing looks wrong among the ${many(chosen, noun)} chosen`;
  return `Among the ${many(chosen, noun)} chosen, ${inSentence(allTrouble(rows, noun).replace(" so far", ""))}`;
}

function allTrouble(rows: readonly { name: string; orders: number }[], noun: { one: string; many: string }): string {
  const found = rows.filter((row) => row.orders > 0);
  if (found.length === 0) return "Nothing has looked wrong so far";
  const most = Math.max(...found.map((row) => row.orders));
  const top = found.filter((row) => row.orders === most);
  if (found.length === 1) return `All trouble so far is “${top[0]!.name}”, ${many(most, noun)}`;
  if (top.length === 2) return `“${top[0]!.name}” and “${top[1]!.name}” are the commonest, ${many(most, noun)} each`;
  if (top.length > 2) return `${top.length} kinds of trouble are equally common, ${many(most, noun)} each`;
  return `“${top[0]!.name}” is the commonest trouble, ${many(most, noun)}`;
}
