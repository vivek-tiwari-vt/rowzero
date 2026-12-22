import type { TableData } from "@/lib/charts";
import { cn } from "@/lib/cn";

const said = (cell: string | number | null) => (cell === null ? "not measured" : typeof cell === "number" ? cell.toLocaleString("en-US") : cell);

/** A chart's values as a table: seen at full size, otherwise only by screen readers. */
export function ChartTable({ table, caption, isHidden = false }: { table: TableData; caption: string; isHidden?: boolean }) {
  const pad = table.head.length > 8 ? "px-1" : "px-2";
  return (
    // Many columns cannot fit a phone: then the table alone scrolls, never the dialog.
    <div className={isHidden ? "sr-only" : "overflow-x-auto"}>
      <table className="num w-full text-dense">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-strong text-secondary">
            {table.head.map((cell, column) => (
              <th key={column} scope="col" className={cn(pad, "py-2 font-medium", column ? "text-right" : "text-left")}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={index} className="border-b">
              {row.map((cell, column) =>
                column ? (
                  <td key={column} className={cn(pad, "py-1 text-right")}>
                    {said(cell)}
                  </td>
                ) : (
                  <th key={column} scope="row" className={cn(pad, "break-words py-1 text-left font-normal")}>
                    {said(cell)}
                  </th>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
