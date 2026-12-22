"use client";

import { useMemo } from "react";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { LiveLine } from "@/components/charts/LiveLine";
import { Button } from "@/components/ui/Button";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { useNextOrders } from "@/hooks/useWatch";
import type { Decision, PolicyUpdate } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/format";
import { stakeFinding, stakePoints } from "@/lib/front";
import { rowName } from "@/lib/labels";
import { orderWhen } from "@/lib/orders/describe";
import { batchSentence, batchWords, sortBatch } from "@/lib/watch";

const COUNT = 20;
const PILES = [
  { key: "fine", title: "Fine", block: "bg-series-none" },
  { key: "alone", title: "Started alone", block: "bg-series-1" },
  { key: "waiting", title: "Waits for you", block: "bg-series-2" },
  { key: "answered", title: "Answered", block: "bg-series-3" },
  { key: "other", title: "No fix started", block: "bg-series-4" },
] as const;

interface Props {
  batch: ReturnType<typeof useNextOrders>;
  context: OrderContext;
  mode: NonNullable<PolicyUpdate["execution_mode"]>;
  onFollow: (id: string) => void;
}

/** One order as a small block that opens it. */
const OrderBlock = ({ order, name, block, onFollow }: { order: Decision; name: string; block: string; onFollow: (id: string) => void }) => (
  <button type="button" title={name} aria-label={`Open ${name}`} onClick={() => onFollow(order.id)} className="flex size-4 items-center justify-center rounded-sm p-0 hit">
    <span aria-hidden className={cn("size-3 rounded-sm", block)} />
  </button>
);

/** The next twenty, decided without anyone watching each one, sorted as they come. */
export function Ending({ batch, context, mode, onFollow }: Props) {
  const piles = sortBatch(batch.next);
  const words = batchWords(mode, COUNT);
  const points = useMemo(() => stakePoints(batch.next, (order) => rowName(context.words, order.external_row_id)), [batch.next, context]);
  const isShort = batch.isAsked && !batch.isRunning && batch.next.length < COUNT;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {/* Stays through a run and after it: removing it would drop the focus, and a stopped run needs a way on. */}
        {batch.isOver ? null : (
          <Button variant={batch.isAsked ? "quiet" : "primary"} pending={batch.isRunning} onClick={batch.run}>
            {words.button}
          </Button>
        )}
        <p role="status" className="text-base text-secondary">
          {batch.isAsked ? batchSentence(batch.next, COUNT) : batch.isOver ? "There are no more orders in this replay." : words.line}
        </p>
      </div>
      {/* Before the click there are no figures, so no empty piles and no empty chart. */}
      {batch.isAsked ? (
        <>
          {isShort ? <p className="text-dense text-secondary">{batch.isOver ? "There are no more orders in this replay." : `It stopped after ${batch.next.length} of ${COUNT}.${batch.failure ? ` ${batch.failure}` : ""}`}</p> : null}
          <div className="grid grid-cols-3 gap-3 md:grid-cols-5">
            {PILES.map((pile) => (
              <div key={pile.key} className="flex min-w-0 flex-col gap-2 border-t border-strong pt-2">
                <p className="text-dense font-medium">
                  {pile.title} <span className="num text-muted">{piles[pile.key].length}</span>
                </p>
                <div className="flex min-h-12 flex-wrap content-start gap-3">
                  {piles[pile.key].map((order) => (
                    <OrderBlock key={order.id} order={order} name={orderWhen(context.words, order)} block={pile.block} onFollow={onFollow} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <ChartCard
            height={CHART_HEIGHT.low}
            empty={points.length === 0 ? "The line starts with the first of the next orders." : null}
            words={{
              finding: points.length ? stakeFinding(usd(points.at(-1)!.total), points.length) : "Money at stake as they come in",
              shows: "Money on orders that may go wrong, added up.",
              howToRead: "Each step to the right is one order; the dot is the newest.",
              source: "The orders checked since you asked.",
              table: { head: ["Order", "Total so far"], rows: points.map((point) => [point.label, usd(point.total)]) },
            }}
          >
            {(size) => <LiveLine points={points} format="usd" names={{ total: "At stake so far", step: "This order" }} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.low} />}
          </ChartCard>
        </>
      ) : null}
    </div>
  );
}
