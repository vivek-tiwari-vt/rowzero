import type { LedgerQuery } from "@/lib/api/types";
import { ms } from "@/lib/format";
import type { IndustryWords } from "@/lib/labels";
import { questionOf } from "@/lib/report/words";
import { Engineers } from "./Engineers";
import { QueryText } from "./QueryText";

/** The queries the AI ran, in order. */
export function LookedAt({ queries, words }: { queries: readonly LedgerQuery[]; words: IndustryWords }) {
  if (queries.length === 0) return <p className="text-dense text-muted">It ran no query of its own.</p>;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-base font-medium">What it looked at</p>
      <ol className="flex flex-col">
        {queries.map((query, at) => (
          <li key={at} className="flex items-baseline justify-between gap-2 border-b py-2 text-dense">
            <span className="min-w-0 break-words text-primary">{questionOf(words, query.metric_label)}</span>
            <span className="num shrink-0 text-muted">
              {query.truncated ? "First " : ""}
              {query.rows.length} {query.rows.length === 1 ? "row" : "rows"}, {ms(query.elapsed_ms)}
            </span>
          </li>
        ))}
      </ol>
      <Engineers>
        <ol className="flex flex-col gap-2">
          {queries.map((query, at) => (
            <li key={at}>
              <QueryText sql={query.sql} />
            </li>
          ))}
        </ol>
      </Engineers>
    </div>
  );
}
