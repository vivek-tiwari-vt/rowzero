"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { Disclosure } from "@/components/ui/Disclosure";
import { Icon } from "@/components/ui/Icon";
import { Num } from "@/components/ui/Num";
import { Pill } from "@/components/ui/Pill";
import type { LedgerQuery, VerifiedMetric } from "@/lib/api/types";
import { compactId, ms } from "@/lib/format";
import { PREVIEW_ROWS } from "@/lib/forensics";
import { plainValue } from "@/lib/signals";

/** A figure the model quoted and a query backs up. The pill opens the query in place. */
export function MetricCard({ metric, query }: { metric: VerifiedMetric; query: LedgerQuery | undefined }) {
  const [open, setOpen] = useState(false);
  const id = `sql-${metric.query_hash}`;
  const shown = metric.rows.slice(0, PREVIEW_ROWS);
  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-elevated p-3">
      <p className="text-dense text-muted">{metric.label}</p>
      <p className="num text-figure font-semibold text-primary">{metric.formatted_value}</p>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="press hit -ml-1 inline-flex h-control items-center gap-2 self-start rounded-md px-1 hover:bg-subtle"
      >
        <Pill>Verified by SQL</Pill>
        <span className="font-mono text-micro text-muted">{compactId(metric.query_hash)}</span>
        <Icon as={open ? ChevronUp : ChevronDown} className="text-muted" />
      </button>
      <Disclosure open={open} id={id}>
        <div className="flex flex-col gap-3 pt-1">
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-subtle p-3 font-mono text-dense text-primary">{metric.sql}</pre>
          <p className="text-dense text-muted">
            <Num className="text-secondary">{metric.rows.length}</Num> rows returned
            {query ? (
              <>
                {" "}in <Num className="text-secondary">{ms(query.elapsed_ms)}</Num>
              </>
            ) : null}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-dense">
              <thead>
                <tr>
                  {metric.columns.map((column) => (
                    <th key={column} className="px-2 py-1 text-left font-mono font-medium text-muted">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((row, at) => (
                  <tr key={at} className="border-t">
                    {row.map((cell, column) => (
                      <td key={column} className="num px-2 py-1 text-primary">
                        {cell === null || cell === undefined ? "—" : plainValue(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {metric.rows.length > shown.length ? (
            <p className="text-dense text-muted">
              Showing the first {shown.length} of {metric.rows.length} rows.
            </p>
          ) : null}
        </div>
      </Disclosure>
    </li>
  );
}
