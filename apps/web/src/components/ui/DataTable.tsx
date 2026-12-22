"use client";

import { useCallback, useState, type HTMLAttributes, type ReactNode, type TdHTMLAttributes } from "react";
import { useScrolledUnder } from "@/hooks/useScrolledUnder";
import { cn } from "@/lib/cn";

export interface DataColumn {
  key: string;
  label: ReactNode;
  /** Numbers are right-aligned, in the header too. */
  align?: "left" | "right";
}

interface Props {
  /** Read by screen readers only. */
  caption: string;
  columns: readonly DataColumn[];
  /** `DataRow`s. */
  children: ReactNode;
  className?: string;
}

/**
 * A plain semantic table: 44 px rows with a hairline between, a quiet header that stays while the frame scrolls. The
 * frame has a height of its own, or the head would leave with the page; a `max-h-*` in `className` replaces it.
 */
export function DataTable({ caption, columns, children, className }: Props) {
  const { under, onScroll } = useScrolledUnder();
  const [scrolls, setScrolls] = useState(false);
  const watch = useCallback((frame: HTMLDivElement) => {
    const seen = new ResizeObserver(() => setScrolls(frame.scrollHeight > frame.clientHeight + 1 || frame.scrollWidth > frame.clientWidth + 1));
    seen.observe(frame);
    seen.observe(frame.firstElementChild!);
    return () => seen.disconnect();
  }, []);
  return (
    // `relative` keeps the screen-reader caption inside this frame; unpositioned, it stretches the page.
    // A Tab stop only while it scrolls, so the keyboard can reach what is further down.
    <div ref={watch} {...(scrolls ? { tabIndex: 0, role: "region", "aria-label": caption } : {})} data-under={under} onScroll={onScroll} className={cn("gutter relative max-h-notify overflow-auto", className)}>
      <table className="w-full border-collapse text-dense">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="h-row">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn("edge-cell sticky top-0 z-10 whitespace-nowrap px-3 text-micro font-medium text-muted first:pl-0 last:pr-0", column.align === "right" ? "text-right" : "text-left")}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function DataRow({ className, ...rest }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("h-toolbar border-b last:border-b-0", className)} {...rest} />;
}

interface CellProps extends TdHTMLAttributes<HTMLTableCellElement> {
  align?: "left" | "right";
}

export function DataCell({ align = "left", className, ...rest }: CellProps) {
  return <td className={cn("whitespace-nowrap px-3 first:pl-0 last:pr-0", align === "right" ? "num text-right" : "text-left", className)} {...rest} />;
}
