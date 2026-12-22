import { DataCell, DataRow, DataTable } from "@/components/ui/DataTable";
import type { VerifiedMetric } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { tableOf } from "@/lib/report/table";
import { questionOf } from "@/lib/report/words";
import { Engineers } from "./Engineers";
import { QueryText } from "./QueryText";

/** Where one number comes from: what was asked, what came back, and the query. */
export function Source({ metric, number, words }: { metric: VerifiedMetric; number: string; words: IndustryWords }) {
  const question = questionOf(words, metric.label);
  const { columns, rows, total } = tableOf(words, metric, number);
  return (
    <div className="flex flex-col gap-2 border-t pt-2">
      <p className="break-words text-base font-medium">{question}</p>
      <DataTable caption={question} columns={columns}>
        {rows.map((row, at) => (
          <DataRow key={at}>
            {row.map((cell) => (
              <DataCell key={cell.key} align={cell.align} className={cell.isIt ? "font-semibold" : undefined}>
                {cell.text}
              </DataCell>
            ))}
          </DataRow>
        ))}
      </DataTable>
      {total > rows.length ? (
        <p className="text-dense text-muted">
          {rows.length} of {total} rows.
        </p>
      ) : null}
      <p className="text-dense text-secondary">Checked against what the query returned.</p>
      <Engineers>
        <QueryText sql={metric.sql} />
      </Engineers>
    </div>
  );
}
