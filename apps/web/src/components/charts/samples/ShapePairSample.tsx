"use client";

import type { ShapeBin } from "@/lib/charts";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { ShapePair } from "../ShapePair";
import { sampleWords } from "./words";

const made = [3, 20, 44, 34, 19, 8, 0, 0];
const BINS: ShapeBin[] = [4, 22, 41, 36, 18, 9, 2, 0].map((a, i) => ({ label: `$${i * 50}`, a, b: made[i] }));

export function ShapePairSample() {
  return (
    <ChartCard words={sampleWords("The made-up rows follow the real ones closely", "Order amounts in real rows and in made-up rows.", "Where the outline follows the filled shape, the two are alike.", ["Amount from", "Real", "Made up"], BINS.map((b) => [b.label, b.a, b.b]))}>
      {(size) => <ShapePair bins={BINS} aLabel="Real rows" bLabel="Made-up rows" height={size === "full" ? FULL_HEIGHT - 40 : undefined} />}
    </ChartCard>
  );
}
