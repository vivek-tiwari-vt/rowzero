import { Num } from "@/components/ui/Num";
import type { LedgerQuery } from "@/lib/api/types";
import { compactId, ms } from "@/lib/format";
import { traceRows } from "@/lib/forensics";
import { Section } from "./Section";

/** The queries the model ran, in order, on a vertical line: number, hash, label, rows and time as the ledger returned them. */
export function ForensicsTimeline({ ledger }: { ledger: LedgerQuery[] }) {
  const rows = traceRows(ledger);
  if (rows.length === 0) return null;
  return (
    <Section title="Queries run">
      <ol className="ml-1 flex flex-col border-l">
        {rows.map((row) => (
          <li key={row.number} className="relative flex flex-col gap-1 pb-3 pl-4 last:pb-0">
            <span aria-hidden className="absolute -left-1 top-1 size-2 rounded-full bg-secondary" />
            <div className="flex items-baseline justify-between gap-2 text-dense">
              <span className="flex min-w-0 items-baseline gap-2">
                <Num className="text-muted">{row.number}</Num>
                <span className="truncate font-mono text-secondary">{compactId(row.hash)}</span>
              </span>
              <Num className="shrink-0 text-secondary">{ms(row.elapsedMs)}</Num>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-dense">
              <span className="min-w-0 truncate text-secondary">{row.label}</span>
              <Num className="shrink-0 text-secondary" unit="rows">
                {row.rows}
              </Num>
            </div>
          </li>
        ))}
      </ol>
    </Section>
  );
}
