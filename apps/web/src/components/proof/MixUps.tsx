"use client";

import { useState } from "react";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Heatmap } from "@/components/charts/Heatmap";
import { Select } from "@/components/ui/Select";
import { LANES, type ArenaLane, type ArenaResult } from "@/lib/arena";
import { mixUps } from "@/lib/findings/proof";
import { pct } from "@/lib/format";
import { problemOf, type IndustryWords } from "@/lib/labels";

/** What each one takes for what. */
export function MixUps({ result, words, isWaiting }: { result: ArenaResult | null; words: IndustryWords; isWaiting: boolean }) {
  const [lane, setLane] = useState<ArenaLane>("rowzero_gpu");
  const grid = mixUps(result?.lanes.find((entry) => entry.lane === lane)?.confusion ?? null);
  const name = (key: string) => (key === "other" ? "Something else" : problemOf(words, key).short);
  const who = LANES.find((entry) => entry.id === lane)!.name;
  const rows = grid?.rows.map((row) => ({ id: row.truth, label: name(row.truth), cells: row.cells.map((cell) => ({ value: cell.share, note: `${cell.count} of ${row.total}` })) })) ?? [];
  const columns = grid?.columns.map(name) ?? [];
  const right = grid?.rows.reduce((sum, row) => sum + (row.cells[grid.columns.indexOf(row.truth)]?.count ?? 0), 0) ?? 0;
  const total = grid?.rows.reduce((sum, row) => sum + row.total, 0) ?? 0;

  return (
    <ChartCard
      waiting={isWaiting && !result ? { kind: "cells", rows: 4, columns: 4 } : null}
      empty={rows.length || (isWaiting && !result) ? null : result ? `${who} has no mix-ups recorded in this run.` : "No run to show."}
      controls={<Select label="Whose mix-ups" value={lane} onChange={(value) => setLane(value as ArenaLane)} options={LANES.map((entry) => ({ value: entry.id, label: entry.name }))} />}
      words={{
        finding: isWaiting && !result ? "" : total ? `${who} named ${right} of ${total} ${words.noun.many} correctly` : "What gets mistaken for what",
        shows: "Each row is what really happened; the columns are what it was called.",
        howToRead: "A strong square from top left to bottom right is good. A strong square anywhere else is a mix-up.",
        source: result ? `One stored run over ${result.test_row_count} ${words.noun.many}.` : "No run yet.",
        table: { head: ["It was", ...columns], rows: rows.map((row) => [row.label, ...row.cells.map((cell) => pct(cell.value))]) },
      }}
    >
      {(size) => <Heatmap columns={columns} rows={rows} ramp="cool" format="percent" height={size === "full" ? FULL_HEIGHT : undefined} />}
    </ChartCard>
  );
}
