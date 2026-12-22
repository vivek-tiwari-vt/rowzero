"use client";

import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import type { ArenaResult } from "@/lib/arena";
import { formatAs } from "@/lib/format";
import type { Noun } from "@/lib/findings/record";
import { measureFinding, valuesOf, type Measure } from "@/lib/findings/proof";

interface Props {
  one: Measure;
  result: ArenaResult | null;
  isWaiting: boolean;
  noun: Noun;
  howToRead: string;
}

/** Three rows of BarRows at their tallest, which holds a name of two lines, so the card is as tall before as after. */
const ROWS = 3 * 48;

/** The three on one measure, over the same orders. */
export function Compare({ one, result, isWaiting, noun, howToRead }: Props) {
  const values = valuesOf(result, one);
  return (
    <ChartCard
      height={ROWS}
      waiting={isWaiting ? { kind: "rows", rows: 3 } : null}
      empty={isWaiting || values.some((entry) => entry.value !== null) ? null : result ? "Nothing was measured here in this run." : "No run to show."}
      words={{
        finding: isWaiting ? "" : measureFinding(result, one),
        shows: `${one.better === "high" ? "Higher" : "Lower"} is better.`,
        howToRead,
        source: result ? `One stored run over ${result.test_row_count} ${noun.many}, each learning from ${result.anchor_count} examples.` : "No run yet.",
        table: { head: ["Who", one.name], rows: values.map(({ lane, value }) => [lane.name, formatAs(one.format, value)]) },
      }}
    >
      {() => <BarRows rows={values.map(({ lane, value }) => ({ id: lane.id, label: lane.name, value, color: lane.color }))} format={one.format} height={ROWS} />}
    </ChartCard>
  );
}
