"use client";

import { memo, useState } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Button } from "@/components/ui/Button";
import { CardRow } from "@/components/ui/CardRow";
import { Disclosure } from "@/components/ui/Disclosure";
import { Section } from "@/components/ui/Section";
import type { Observability } from "@/lib/api/types";
import { aiFinding } from "@/lib/findings/record";
import { formatAs, modelShort } from "@/lib/format";
import { aiRows, costText } from "@/lib/record/shape";
import { Wrong } from "./Wrong";

/** What the language models cost, beside what went wrong. */
export const Cost = memo(function Cost({ figures, workspace, signal }: { figures: Observability | null; workspace: string | null; signal: string }) {
  const [isTechnical, setTechnical] = useState(false);
  const rows = aiRows(figures?.ai ?? []);
  const said = (row: (typeof rows)[number]) => `About ${formatAs("count", row.words)} words, ${costText(row.cost)}${row.errors ? `, ${row.errors} failed` : ""}`;

  return (
    <Section title="What did it cost, and what went wrong?" line="The AI that reads and writes is paid for by the word.">
      <CardRow>
        <ChartCard
          waiting={figures ? null : { kind: "rows", rows: 2 }}
          empty={figures && rows.length === 0 ? "Each call to an AI that reads and writes is counted here." : null}
          words={{
            finding: figures ? aiFinding(rows, costText) : "",
            shows: "Calls to the AI that reads and writes, with words and cost.",
            howToRead: "The quick one does short jobs, the careful one looks into things. A longer bar is more calls.",
            source: "Every call of the chosen stretch. Words are estimated from what the model reports.",
            table: { head: ["Model", "Calls", "About, words", "Cost"], rows: rows.map((row) => [row.label, row.calls, row.words, costText(row.cost)]) },
          }}
        >
          {(size) => (
            <div className="flex flex-col gap-3">
              <BarRows rows={rows.map((row) => ({ id: row.id, label: row.label, value: row.calls, note: said(row) }))} format="count" height={size === "full" ? FULL_HEIGHT : undefined} />
              <ul className="flex flex-col gap-1 text-dense text-secondary">
                {rows.map((row) => (
                  <li key={row.id}>
                    {row.label}: {said(row)}.
                  </li>
                ))}
              </ul>
              <div>
                <Button className="-ml-3" aria-expanded={isTechnical} onClick={() => setTechnical(!isTechnical)}>
                  For engineers
                </Button>
                <Disclosure open={isTechnical}>
                  <ul className="flex flex-col gap-1 break-words font-mono text-dense text-muted">
                    {(figures?.ai ?? []).map((use) => (
                      <li key={`${use.model} ${use.role}`}>
                        {modelShort(use.model)}: {use.prompt_tokens} tokens in, {use.completion_tokens} out
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              </div>
            </div>
          )}
        </ChartCard>
        <Wrong figures={figures} workspace={workspace} signal={signal} />
      </CardRow>
    </Section>
  );
});
