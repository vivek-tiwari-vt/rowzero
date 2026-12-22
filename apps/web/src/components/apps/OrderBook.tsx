"use client";

import { memo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { DataCell, DataRow, DataTable } from "@/components/ui/DataTable";
import { LoadError } from "@/components/ui/LoadError";
import { Skeleton } from "@/components/ui/Skeleton";
import type { ApiError } from "@/lib/api/errors";
import type { PracticeOrder } from "@/lib/api/types";
import { fixOf, rowName, type IndustryWords } from "@/lib/labels";
import { dayTime } from "@/lib/when";

const versionOf = (order: PracticeOrder) => `${order.external_row_id} ${order.updated_at}`;

/** The order system built into the demo. A row that just changed is washed once. */
export const OrderBook = memo(function OrderBook({ orders, error, words, onRetry }: { orders: PracticeOrder[] | null; error: ApiError | null; words: IndustryWords; onRetry: () => unknown }) {
  const [seen, setSeen] = useState(orders);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  if (orders !== seen) {
    setSeen(orders);
    if (seen && orders) {
      const known = new Set(seen.map(versionOf));
      setFresh(new Set(orders.map(versionOf).filter((version) => !known.has(version))));
    }
  }
  return (
    <Card>
      <div className="flex flex-col gap-1">
        <h3 className="text-title font-semibold">The practice order book</h3>
        <p className="text-pretty text-dense text-secondary">An order system built into the demo. A started fix changes it here.</p>
      </div>
      {error && !orders ? <LoadError error={error} onRetry={onRetry} /> : null}
      {!orders && !error ? <Skeleton className="h-band" /> : null}
      {orders?.length === 0 ? <p className="text-dense text-muted">Nothing has been changed yet. Start the {words.noun.many}, or approve a fix, and it shows here.</p> : null}
      {orders?.length ? (
        <DataTable
          caption="What the practice book has changed"
          columns={[
            { key: "order", label: words.noun.id },
            { key: "change", label: "Changed" },
            { key: "when", label: "When", align: "right" },
          ]}
        >
          {orders.map((order) => (
            <DataRow key={order.external_row_id} data-fresh={fresh.has(versionOf(order))}>
              <DataCell title={order.external_row_id}>{rowName(words, order.external_row_id)}</DataCell>
              <DataCell className="whitespace-normal">
                {Object.entries(order.changes)
                  .map(([column, value]) => fixOf(words, column, value).name)
                  .join(", ")}
              </DataCell>
              <DataCell align="right">{dayTime(order.updated_at)}</DataCell>
            </DataRow>
          ))}
        </DataTable>
      ) : null}
    </Card>
  );
});
