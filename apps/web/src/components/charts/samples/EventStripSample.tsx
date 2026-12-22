"use client";

import type { StripEvent } from "@/lib/charts";
import { utcTime } from "@/lib/layout/lanes";
import { ChartCard } from "../ChartCard";
import { EventStrip } from "../EventStrip";
import { wave } from "./series";
import { sampleWords } from "./words";

const FROM = Date.UTC(2026, 11, 21, 10, 0);
const TO = FROM + 60 * 60_000;
const EVENTS: StripEvent[] = wave(40, 30, 28).map((minute, i) => ({ id: `e${i}`, at: FROM + ((minute + i * 7) % 60) * 60_000, label: i % 5 ? "Order came in" : "Fix started", color: i % 5 ? "series-none" : "series-1" }));
// Hard case: many in the same minute.
const BURST: StripEvent[] = Array.from({ length: 14 }, (_, i) => ({ id: `burst${i}`, at: FROM + 45 * 60_000, label: "Order came in", color: "series-none" }));
const ALL = [...EVENTS, ...BURST];

export function EventStripSample() {
  return (
    <ChartCard
      words={sampleWords("A burst of orders arrived at 10:45", "Orders and fixes in one hour.", "Left to right is time in UTC. Dots that would touch are stacked.", ["Time (UTC)", "What"], [["10:20 to 10:30", "Stopped"], ...ALL.map((e) => [utcTime(e.at), e.label])])}
      legend={[{ label: "Order came in", color: "series-none" }, { label: "Fix started", color: "series-1" }]}
    >
      {() => <EventStrip events={ALL} from={FROM} to={TO} bands={[{ from: FROM + 20 * 60_000, to: FROM + 30 * 60_000, label: "Stopped" }]} />}
    </ChartCard>
  );
}
