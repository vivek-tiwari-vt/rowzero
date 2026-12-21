"use client";

import { flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useElementWidth } from "@/hooks/useElementWidth";
import { useStickyScroll } from "@/hooks/useStickyScroll";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { maxDeltaEv } from "@/lib/decision";
import { gridLayout, RESCUE_MIN } from "@/lib/gridLayout";
import { buildColumns, flexibleColumn, RIGHT_ALIGNED, type GridContext } from "./gridColumns";

const ROW_HEIGHT = 32;

interface Props {
  decisions: Decision[];
  context: Omit<GridContext, "signalsWidth" | "deltaScale" | "loaded">;
  selectedId: string | null;
  /** Ids of the rows of the latest stream event: they get the fresh-row wash. */
  fresh: readonly string[];
  onSelect: (id: string) => void;
  /** Moves the selection by `step` rows and returns the new row's index, or null when nothing moved. */
  onMove: (step: number) => number | null;
  /** True while the first rows have not arrived yet. */
  loading: boolean;
  onPlay: () => void;
}

export function DecisionGrid({ decisions, context, selectedId, fresh, onSelect, onMove, loading, onPlay }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const measured = useElementWidth();
  const { signals, quantiles, signalsWidth } = gridLayout(measured.width, context.hasQuantiles);
  const deltaScale = useMemo(() => maxDeltaEv(decisions), [decisions]);
  const loaded = decisions.length;
  const columns = useMemo(
    () => buildColumns({ ...context, signalsWidth, deltaScale, loaded }, { signals, quantiles, signalsWidth }),
    [context, signals, quantiles, signalsWidth, deltaScale, loaded],
  );
  const table = useReactTable({ data: decisions, columns, getCoreRowModel: getCoreRowModel(), getRowId: (decision) => decision.id });
  const rows = table.getRowModel().rows;
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    getItemKey: (index) => rows[index]?.id ?? index,
  });

  useStickyScroll(scroller, decisions, ROW_HEIGHT);

  const move = (step: number) => {
    const at = onMove(step);
    if (at !== null) virtual.scrollToIndex(at, { align: "auto" });
  };
  useShortcuts({ j: () => move(1), k: () => move(-1) });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    move(event.key === "ArrowDown" ? 1 : -1);
  };

  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const flexible = flexibleColumn({ signals, quantiles, signalsWidth });
  const flexibleTrack = signals ? "minmax(0, 1fr)" : `minmax(${RESCUE_MIN}px, 1fr)`;
  const template = headers.map((h) => (h.column.id === flexible ? flexibleTrack : `${h.getSize()}px`)).join(" ");

  if (loading) {
    return (
      <div className="flex flex-col gap-1 p-4" aria-busy>
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-row" />
        ))}
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="p-4">
        <EmptyState
          message="No rows have been scored yet."
          action={
            <Button variant="ghost" onClick={onPlay}>
              Play stream
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div
      ref={(node) => {
        scroller.current = node;
        measured.ref(node);
      }}
      role="grid"
      tabIndex={0}
      aria-label="Decisions"
      aria-rowcount={rows.length + 1}
      onKeyDown={onKeyDown}
      className="h-full overflow-y-auto overflow-x-hidden"
    >
      <div>
        <div
          role="row"
          className="sticky top-0 z-10 grid h-row items-center border-b bg-canvas text-micro text-muted"
          style={{ gridTemplateColumns: template }}
        >
          {headers.map((header) => (
            <div key={header.id} role="columnheader" className={cn("min-w-0 px-3", RIGHT_ALIGNED.has(header.column.id) && "text-right")}>
              <span className="block truncate">{flexRender(header.column.columnDef.header, header.getContext())}</span>
            </div>
          ))}
        </div>
        <div role="rowgroup" className="relative" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            const selected = row.id === selectedId;
            return (
              <div
                key={row.id}
                role="row"
                aria-rowindex={item.index + 2}
                aria-selected={selected}
                data-fresh={fresh.includes(row.id)}
                onClick={() => onSelect(row.id)}
                className={cn(
                  "absolute left-0 top-0 grid w-full cursor-pointer items-center border-b",
                  selected ? "bg-accent-soft" : "hover:bg-panel",
                )}
                style={{ height: ROW_HEIGHT, transform: `translateY(${item.start}px)`, gridTemplateColumns: template }}
              >
                {selected ? <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-accent" /> : null}
                {row.getVisibleCells().map((cell) => (
                  <div key={cell.id} role="gridcell" className={cn("min-w-0 px-3", RIGHT_ALIGNED.has(cell.column.id) && "text-right")}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
