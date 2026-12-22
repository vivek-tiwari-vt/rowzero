"use client";

import { useRef } from "react";
import { cn } from "@/lib/cn";
import { draggedWidth, type Column } from "@/lib/orders/columns";

/** Drags the column's moving edge; the arrow keys move it too. */
export function ColumnHandle({ column, onResize }: { column: Column; onResize: (width: number) => void }) {
  const from = useRef({ x: 0, width: 0 });
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`${column.label} column width`}
      aria-valuenow={column.width}
      aria-valuemin={column.min}
      aria-valuemax={column.max}
      tabIndex={0}
      className={cn("absolute inset-y-1 w-1 cursor-col-resize touch-none rounded-sm hover:bg-accent-soft focus-visible:bg-accent-soft", column.edge === "right" ? "-right-2" : "-left-2")}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        from.current = { x: event.clientX, width: column.width };
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) onResize(draggedWidth(column, from.current.width, event.clientX - from.current.x));
      }}
      onKeyDown={(event) => {
        const step = event.key === "ArrowRight" ? 8 : event.key === "ArrowLeft" ? -8 : 0;
        if (!step) return;
        event.preventDefault();
        onResize(draggedWidth(column, column.width, step));
      }}
    />
  );
}
