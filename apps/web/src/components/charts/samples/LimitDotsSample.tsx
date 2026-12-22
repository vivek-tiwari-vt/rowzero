"use client";

import { useState } from "react";
import type { LimitDot } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { LimitDots } from "../LimitDots";
import { wave } from "./series";
import { sampleWords } from "./words";

const worth = wave(50, 90, 80, 3);
const DOTS: LimitDot[] = wave(50, 120, 110).map((cost, i) => ({ id: `d${i}`, cost: (cost + i * 17) % 240, worth: worth[i] - (i % 9 === 0 ? 100 : 0), label: `Fix for order ${i + 1}` }));

export function LimitDotsSample() {
  const [limit, setLimit] = useState(100);
  return (
    <ChartCard words={sampleWords("Most cheap fixes are worth doing without asking", "Each fix by what it costs and what it is worth, over 50 past orders.", "Drag the line, or focus it and use the arrow keys. Left of the line starts by itself.", ["Fix", "Cost", "Worth"], DOTS.map((d) => [d.label, formatAs("usd", d.cost), formatAs("usd", d.worth)]))}>
      {(size) => <LimitDots dots={DOTS} limit={limit} onLimit={setLimit} max={250} height={size === "full" ? FULL_HEIGHT : undefined} />}
    </ChartCard>
  );
}
