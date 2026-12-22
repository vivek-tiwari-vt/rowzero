"use client";

import { useRouter } from "next/navigation";
import { useContext } from "react";
import { Bubbles } from "@/components/charts/Bubbles";
import { useWords } from "@/components/shell/useWords";
import { useOrderContext } from "@/hooks/useOrderContext";
import { CHART_HEIGHT } from "@/lib/charts";
import { dotsTable, largestFinding, nameOf, num, text } from "@/lib/findings/screens";
import { problemOf } from "@/lib/labels";
import { withBusiness } from "@/lib/pages";
import type { Row } from "@/lib/screens/rows";
import { useWorkspace } from "@/state/workspace";
import { Frame } from "../Frame";
import { Mode } from "../mode";

export function DotsPiece({ title, rows }: { title: string; rows: readonly Row[] }) {
  const words = useWords();
  const context = useOrderContext(null);
  const { activeSlug } = useWorkspace();
  const router = useRouter();
  const { isPreview } = useContext(Mode);
  const colorOf = (problem: string) => context?.colorOf(problem) ?? ("series-none" as const);
  const points = rows.map((row) => ({
    id: text(row.decision_id),
    x: num(row.chance_bad) ?? 0,
    y: num(row.at_stake_usd) ?? 0,
    size: Math.max(0, num(row.worth_usd) ?? 0),
    color: colorOf(text(row.problem)),
    label: nameOf(words, row),
  }));
  const legend = [...new Set(rows.map((row) => text(row.problem)))].map((problem) => ({ label: problemOf(words, problem).short, color: colorOf(problem), mark: "dot" as const }));
  return (
    <Frame
      title={title}
      rows={rows}
      kind="line"
      height={CHART_HEIGHT.high}
      legend={legend}
      finding={largestFinding(rows, words)}
      howToRead={`One dot is one ${words.noun.one}: further right is a higher chance of trouble, higher up is more money at stake. A bigger dot is worth more to fix.`}
      table={dotsTable(rows, words)}
    >
      {(height) => (
        <Bubbles
          points={points}
          xLabel="Chance of trouble"
          yLabel="At stake"
          sizeLabel="Worth of the fix"
          xFormat="percent"
          yFormat="usd"
          sizeFormat="usd"
          height={height}
          onPick={isPreview ? undefined : (id) => router.push(withBusiness(`/app/orders?order=${encodeURIComponent(id)}`, activeSlug))}
        />
      )}
    </Frame>
  );
}
