import type { HTMLAttributes, ReactNode, TdHTMLAttributes } from "react";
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

/** A plain semantic table: hairline rows, 32 px rows, a `micro` muted header. Wide tables scroll sideways inside it. */
export function DataTable({ caption, columns, children, className }: Props) {
  return (
    // `relative` keeps the screen-reader caption inside this frame; unpositioned, it stretches the page.
    <div className={cn("relative overflow-x-auto", className)}>
      <table className="w-full border-collapse text-base">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="h-row border-b">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn("whitespace-nowrap px-3 text-micro font-medium text-muted first:pl-0 last:pr-0", column.align === "right" ? "text-right" : "text-left")}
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
  return <tr className={cn("h-row border-b", className)} {...rest} />;
}

interface CellProps extends TdHTMLAttributes<HTMLTableCellElement> {
  align?: "left" | "right";
}

export function DataCell({ align = "left", className, ...rest }: CellProps) {
  return <td className={cn("whitespace-nowrap px-3 first:pl-0 last:pr-0", align === "right" ? "num text-right" : "text-left", className)} {...rest} />;
}
