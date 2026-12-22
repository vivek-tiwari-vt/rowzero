"use client";

import { useState } from "react";
import type { Bubble } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { Bubbles } from "../Bubbles";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { wave } from "./series";
import { sampleWords } from "./words";

const money = wave(80, 400, 380, 5);
const POINTS: Bubble[] = wave(80, 45, 45).map((chance, i) => ({
  id: `b${i}`,
  x: ((chance + i * 13) % 101) / 100,
  y: money[i],
  size: money[(i + 7) % 80],
  color: (["series-none", "series-1", "series-2"] as const)[i % 3],
  label: `Order ${i + 1}`,
}));

// Hard case: more points than are drawn.
const MANY: Bubble[] = wave(400, 200, 180).map((y, i) => ({ id: `m${i}`, x: ((i * 37) % 400) / 400, y, size: (i % 23) + 1, color: "series-1", label: `Order ${i + 1}` }));

export function BubblesSample() {
  const [chosen, setChosen] = useState<ReadonlySet<string>>();
  return (
    <>
    <ChartCard
      words={sampleWords("A few orders are both likely trouble and expensive", "Every order by the chance of going wrong and its money.", "Right is riskier, up is more money, a larger dot is more at stake. Drag a box to choose orders, or press Space on a dot. Escape clears.", ["Order", "Chance", "Money"], POINTS.map((p) => [p.label, formatAs("percent", p.x), formatAs("usd", p.y)]))}
      legend={[{ label: "Fine", color: "series-none" }, { label: "Stolen card", color: "series-1" }, { label: "Borrowed account", color: "series-2" }]}
    >
      {(size) => (
        <Bubbles
          points={POINTS}
          xLabel="Chance of going wrong"
          yLabel="Money"
          sizeLabel="At stake"
          sizeFormat="usd"
          xFormat="percent"
          yFormat="usd"
          xLine={0.5}
          yLine={400}
          corners={["Costly, unlikely", "Look here", "Small, likely", "Small, unlikely"]}
          chosen={chosen}
          onBox={(ids) => setChosen(ids ? new Set(ids) : undefined)}
          height={size === "full" ? FULL_HEIGHT : undefined}
        />
      )}
    </ChartCard>
    <ChartCard words={sampleWords("Hard case: 400 orders, the 300 largest drawn", "The most dots one chart takes.", "Right is riskier, up is more money.", ["Order", "Chance", "Money"], MANY.map((p) => [p.label, formatAs("percent", p.x), formatAs("usd", p.y)]))}>
      {() => <Bubbles points={MANY} xLabel="Chance of going wrong" yLabel="Money" sizeLabel="Items" sizeFormat="count" xFormat="percent" yFormat="usd" />}
    </ChartCard>
    </>
  );
}
