import { atRisk, type Arrival } from "../arrivals.ts";
import { formatAs } from "../format.ts";
import type { Connection } from "../stream.ts";
import { dayTime } from "../when.ts";

const count = (value: number) => formatAs("count", value);

/** The title. About as long whatever the figures, so it does not go from one line to two while orders come in. */
export function atStakeFinding(orders: readonly Arrival[], noun: { one: string; many: string }): string {
  if (!orders.length) return `Money at stake, as each ${noun.one} comes in`;
  const risk = atRisk(orders);
  const all = `${count(orders.length)} ${orders.length === 1 ? noun.one : noun.many}`;
  if (!risk.orders) return `Nothing is at stake so far, in ${all}`;
  return `${formatAs("usd", risk.atStake)} is at stake so far, in ${count(risk.orders)} of ${all}`;
}

/** The line under the title. Its three endings are about as long, so nothing moves when the orders stop. */
export function atStakeShows(orders: readonly Arrival[], noun: { one: string }, live: { running: boolean; connection: Connection }): string {
  const last = orders.at(-1);
  const now = live.connection !== "open" ? "Waiting for the connection." : live.running || !last ? "It grows as they come in." : `Last one: ${dayTime(last.at.toISOString())}.`;
  return `Every ${noun.one} that may go wrong, added up. ${now}`;
}
