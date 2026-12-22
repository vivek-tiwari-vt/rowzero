"use client";

import { useMemo } from "react";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { LiveLine } from "@/components/charts/LiveLine";
import type { Arrival } from "@/lib/arrivals";
import { CHART_HEIGHT } from "@/lib/charts";
import { atStakeFinding, atStakeShows } from "@/lib/findings/atStakeLive";
import { formatAs } from "@/lib/format";
import { rowName, type IndustryWords } from "@/lib/labels";
import { SHOWN, type LivePoint } from "@/lib/liveLine";
import { clock } from "@/lib/when";
import { useStream } from "@/state/stream";

interface Props {
  /** Every order, oldest first; null until all are known. */
  orders: readonly Arrival[] | null;
  /** That load failed, so older orders are not coming. */
  failed: boolean;
  words: IndustryWords;
  onOpen: (decisionId: string) => void;
}

/** Money at stake as it comes in. */
export function AtStakeLive({ orders, failed, words, onOpen }: Props) {
  const { connection, stream } = useStream().state;
  const points = useMemo(() => {
    let total = 0;
    return (orders ?? []).map((order): LivePoint => ({ id: order.id, label: rowName(words, order.externalId), at: clock(order.at), total: (total += order.atStake) }));
  }, [orders, words]);
  const { noun } = words;
  const isWaiting = orders === null && !failed;
  // Only the rows shown are written out: this renders on every event of the stream.
  const older = points.length - Math.min(points.length, SHOWN);

  return (
    <ChartCard
      fills
      waiting={isWaiting ? { kind: "line" } : null}
      words={{
        finding: isWaiting ? "" : atStakeFinding(orders ?? [], noun),
        shows: atStakeShows(orders ?? [], noun, { running: stream?.running ?? false, connection }),
        howToRead: `Each step from left to right is one ${noun.one}, in the order they came; the dot is the newest. The line goes up when one may go wrong, by the money it puts at stake, and stays level when it is fine. Point at the line to hold it still. Times are UTC.`,
        source: `Every ${noun.one} checked for this business so far, ${formatAs("count", points.length)} in all. The line shows the newest ${SHOWN}.`,
        table: {
          head: [noun.id, "Came in (UTC)", "At stake", "Total so far"],
          rows: (orders ?? [])
            .slice(-SHOWN)
            .map((order, index) => [points[older + index].label, points[older + index].at, formatAs("usd", order.atStake), formatAs("usd", points[older + index].total)])
            .reverse(),
        },
      }}
      empty={points.length ? null : orders ? `The line starts with the first ${noun.one} that comes in.` : "The older figures could not be loaded."}
    >
      {(size) => <LiveLine points={points} format="usd" names={{ total: "At stake so far", step: `This ${noun.one}` }} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} onPick={onOpen} />}
    </ChartCard>
  );
}
