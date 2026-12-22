"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, useState, type ReactNode } from "react";
import { NewOnes } from "@/components/data/NewOnes";
import { OrderLine } from "@/components/data/OrderLine";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useElementWidth } from "@/hooks/useElementWidth";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useOpenedOrder } from "@/hooks/useOpenedOrder";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useRemembered } from "@/hooks/useRemembered";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { gridTemplate, layoutColumns, readWidths } from "@/lib/orders/columns";
import { isOrdinary } from "@/lib/orders/filter";
import { fold, toggleFold, type Line } from "@/lib/orders/fold";
import { heldBack } from "@/lib/orders/older";
import { ColumnHandle } from "./ColumnHandle";
import { FoldRow } from "./FoldRow";
import { OrderRow } from "./OrderRow";

interface Props {
  context: OrderContext;
  /** Newest first, already filtered. */
  orders: readonly Decision[];
  total: number;
  loading: boolean;
  onStart: () => void;
  openId: string | null;
  onOpen: (id: string) => void;
  showEvery: boolean;
  compact: boolean;
  /** After the last row, inside the scrolled box. */
  end: ReactNode;
}

export function OrderTable({ context, orders, total, loading, onStart, openId, onOpen, showEvery, compact, end }: Props) {
  const frame = useElementWidth();
  const scroller = useRef<HTMLDivElement>(null);
  const [stored, store] = useRemembered("rowzero-orders-widths");
  const widths = readWidths(stored);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState<string | null>(null);
  // `j` and `k` go on from the order that was opened last, however it was opened.
  const [seenOpen, setSeenOpen] = useState(openId);
  if (seenOpen !== openId) {
    setSeenOpen(openId);
    if (openId) setCursor(openId);
  }
  // While someone reads further down, new orders wait above instead of pushing the page.
  const [heldAt, setHeldAt] = useState<string | null>(null);
  const read = heldBack(orders, heldAt);
  const held = orders.length - read.length;
  const lines: Line<Decision>[] = showEvery ? read.map((row) => ({ kind: "row", row })) : fold(read, isOrdinary, opened);

  // Beside the side panel the table gives up columns; on a phone the same orders are lines.
  const columns = layoutColumns(frame.width, widths);
  const narrow = columns === null;
  const rowHeight = compact ? 40 : 52;
  // A fold's button and the hairline under it.
  const phone = !useMinWidth(768);
  const foldHeight = narrow || phone ? 45 : 33;
  const virtual = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => (lines[index]?.kind === "fold" ? foldHeight : narrow ? 150 : rowHeight),
    getItemKey: (index) => {
      const line = lines[index]!;
      return `${line.kind}-${line.kind === "row" ? line.row.id : line.id}-${narrow ? "line" : rowHeight}-${foldHeight}`;
    },
    // The sticky heading lies inside the scroller and is as high as this.
    scrollPaddingEnd: narrow ? 0 : 36,
    overscan: 8,
  });

  const rows = lines.flatMap((line, index) => (line.kind === "row" ? [{ id: line.row.id, index }] : []));
  const reveal = (id: string) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (row) virtual.scrollToIndex(row.index, { align: "auto" });
  };
  const move = (step: number) => {
    const at = rows.findIndex((row) => row.id === (cursor ?? openId));
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + step))];
    if (!next) return;
    setCursor(next.id);
    if (openId) onOpen(next.id);
    virtual.scrollToIndex(next.index, { align: "auto" });
  };
  useShortcuts({ j: () => move(1), k: () => move(-1), enter: () => cursor && onOpen(cursor) });
  useOpenedOrder(scroller, openId, narrow, reveal);

  if (total === 0) {
    return loading ? (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-toolbar" />
        ))}
      </div>
    ) : (
      <EmptyState
        message={`No ${context.words.noun.many} have arrived yet.`}
        action={
          <Button variant="quiet" onClick={onStart}>
            Play sample {context.words.noun.many}
          </Button>
        }
      />
    );
  }

  const template = columns ? { gridTemplateColumns: gridTemplate(columns) } : undefined;
  const keys = columns?.map((column) => column.key).join(" ") ?? "";
  const resize = (key: string, width: number) => {
    const fitted = Object.fromEntries((columns ?? []).filter((column) => column.width).map((column) => [column.key, column.width]));
    store(JSON.stringify({ ...widths, ...fitted, [key]: width }));
  };
  return (
    <div ref={frame.ref} className="flex min-w-0 flex-col gap-2">
      {orders.length === 0 ? <EmptyState message={`None of the listed ${context.words.noun.many} match what is chosen.`} /> : null}
      <div className="relative">
        {/* Laid over the table, so it takes no height and nothing moves under the reader. */}
        {held > 0 ? (
          <NewOnes
            count={held}
            noun={context.words.noun}
            className="absolute left-1/2 top-12 z-20 -translate-x-1/2"
            onShow={() => {
              setHeldAt(null);
              scroller.current?.scrollTo({ top: 0 });
            }}
          />
        ) : null}
        <div
          ref={scroller}
          onScroll={(event) => {
            const away = event.currentTarget.scrollTop > 0;
            if (away !== (heldAt !== null)) setHeldAt(away ? (orders[0]?.created_at ?? null) : null);
          }}
          className="gutter relative max-h-notify overflow-y-auto overflow-x-hidden"
        >
          <div role={narrow ? undefined : "table"} aria-label={`Latest ${context.words.noun.many}`} aria-rowcount={narrow ? undefined : lines.length + 1}>
            {columns ? (
              <div role="row" aria-rowindex={1} className="sticky top-0 z-10 grid h-row items-center gap-2 border-b bg-canvas px-2" style={template}>
                {columns.map((column) => (
                  <span key={column.key} role="columnheader" className={cn("relative text-micro font-medium text-muted", column.key === "fix" && "text-right", (column.key === "unusual" || column.key === "status") && "pl-4")}>
                    {column.key === "order" ? context.words.noun.id : column.label}
                    {column.width ? <ColumnHandle column={column} onResize={(width) => resize(column.key, width)} /> : null}
                  </span>
                ))}
              </div>
            ) : null}
            <div role={narrow ? undefined : "rowgroup"} className="relative" style={{ height: virtual.getTotalSize() }}>
              {virtual.getVirtualItems().map((item) => {
                const line = lines[item.index]!;
                if (narrow) {
                  return (
                    <div key={item.key} ref={virtual.measureElement} data-index={item.index} data-order={line.kind === "row" ? line.row.id : undefined} className="absolute inset-x-0 border-b" style={{ top: item.start }}>
                      {line.kind === "row" ? (
                        <OrderLine order={line.row} context={context} onOpen={onOpen} chosen={line.row.id === openId || line.row.id === cursor} />
                      ) : (
                        <div className="h-toolbar px-2">
                          <FoldRow orders={line.rows} open={line.open} context={context} onToggle={() => setOpened(toggleFold(opened, line))} />
                        </div>
                      )}
                    </div>
                  );
                }
                const place = { top: item.start, height: item.size };
                return line.kind === "fold" ? (
                  <div key={item.key} role="row" aria-rowindex={item.index + 2} className="move absolute inset-x-0 border-b px-2" style={place}>
                    <span role="cell">
                      <FoldRow orders={line.rows} open={line.open} context={context} onToggle={() => setOpened(toggleFold(opened, line))} />
                    </span>
                  </div>
                ) : (
                  <div
                    key={item.key}
                    role="row"
                    aria-rowindex={item.index + 2}
                    aria-current={line.row.id === (cursor ?? openId) || undefined}
                    data-order={line.row.id}
                    data-fresh={item.index === 0 && heldAt === null}
                    onClick={() => onOpen(line.row.id)}
                    className={cn("move absolute inset-x-0 grid cursor-pointer items-center gap-2 border-b px-2 hover:bg-subtle", (line.row.id === openId || line.row.id === cursor) && "bg-accent-soft")}
                    style={{ ...place, ...template }}
                  >
                    <OrderRow order={line.row} context={context} compact={compact} columns={keys} onOpen={onOpen} />
                  </div>
                );
              })}
            </div>
          </div>
          {end}
        </div>
      </div>
    </div>
  );
}
