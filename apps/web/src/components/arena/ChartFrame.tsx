import type { ReactNode } from "react";

/** A title, the chart, and a visually hidden table with the same figures for screen readers. */
export function ChartFrame({ title, table, children }: { title: string; table: ReactNode; children: ReactNode }) {
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption className="text-base font-semibold text-primary">{title}</figcaption>
      <div aria-hidden>{children}</div>
      <table className="sr-only">
        <caption>{title}</caption>
        {table}
      </table>
    </figure>
  );
}
