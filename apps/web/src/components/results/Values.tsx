"use client";

import { useState } from "react";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Heatmap } from "@/components/charts/Heatmap";
import { Select } from "@/components/ui/Select";
import { valueFinding, valueRows } from "@/lib/findings/results";
import { formatAs } from "@/lib/format";
import { aNoun } from "@/lib/automations/limit";
import { columnName, problemOf, valueText } from "@/lib/labels";
import { emptyText, type ResultsData } from "./shared";

/** What the values have to do with it: each entry of one value against the problems. Over every stored order. */
export function Values({ data }: { data: ResultsData }) {
  const { context, insights, failed, onFilter } = data;
  const { words } = context;
  const { noun } = words;
  const values = insights?.values ?? [];
  const columns = [...new Set(values.map((one) => one.column))];
  const [chosen, setChosen] = useState("");
  const column = columns.includes(chosen) ? chosen : (columns[0] ?? "");
  const problems = (insights?.problems ?? []).map((one) => one.problem);
  const names = problems.map((problem) => problemOf(words, problem).short);
  const rows = valueRows(values, column, problems).map((row) => ({ id: row.value, label: valueText(words, column, row.value), shares: row.shares }));
  const isWaiting = !insights && !failed;

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "cells", rows: 5, columns: 4 } : null}
      empty={emptyText(data, rows.length > 0 && problems.length > 0, `The squares fill once ${aNoun(noun.one)} has looked like a problem.`)}
      controls={columns.length > 1 ? <Select label="Which value" value={column} onChange={setChosen} options={columns.map((one) => ({ value: one, label: columnName(words, one) }))} /> : undefined}
      words={{
        finding: isWaiting ? "" : valueFinding(rows, names),
        shows: `For each entry of “${column ? columnName(words, column) : "a value"}”, the share of its ${noun.many} that looked like each problem.`,
        howToRead: "A stronger square means more of that row looked like that problem. Choose a square to narrow the page to the problem.",
        source: `Every stored ${noun.one}; the eight commonest entries.`,
        table: { head: [column ? columnName(words, column) : "Value", ...names], rows: rows.map((row) => [row.label, ...row.shares.map((one) => formatAs("percent", one.share))]) },
      }}
    >
      {(size) => (
        <Heatmap
          columns={names}
          rows={rows.map((row) => ({ id: row.id, label: row.label, cells: row.shares.map((one) => ({ value: one.share, note: `${one.had} ${one.had === 1 ? noun.one : noun.many}` })) }))}
          ramp="heat"
          format="percent"
          height={size === "full" ? FULL_HEIGHT : undefined}
          chosenColumn={data.filter.problem === undefined ? undefined : problems.indexOf(data.filter.problem)}
          onPick={(_, at) => onFilter({ problem: problems[at] })}
        />
      )}
    </ChartCard>
  );
}
