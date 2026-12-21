import { Num } from "@/components/ui/Num";
import type { LedgerQuery } from "@/lib/api/types";
import { compactId, ms } from "@/lib/format";
import { traceRows } from "@/lib/forensics";
import { Section } from "./Section";

const COLUMNS = "24px 80px 1fr 56px 64px";

/** The queries the model ran, as the ledger returned them. */
export function TraceList({ ledger }: { ledger: LedgerQuery[] }) {
  const rows = traceRows(ledger);
  if (rows.length === 0) return null;
  return (
    <Section title="Queries run">
      <ol className="flex flex-col">
        {rows.map((row) => (
          <li key={row.number} className="grid h-row items-center gap-2 border-b text-dense" style={{ gridTemplateColumns: COLUMNS }}>
            <Num className="text-muted">{row.number}</Num>
            <span className="font-mono text-secondary">{compactId(row.hash)}</span>
            <span className="truncate text-secondary">{row.label}</span>
            <Num className="text-right text-secondary" unit="rows">
              {row.rows}
            </Num>
            <Num className="text-right text-secondary">{ms(row.elapsedMs)}</Num>
          </li>
        ))}
      </ol>
    </Section>
  );
}
