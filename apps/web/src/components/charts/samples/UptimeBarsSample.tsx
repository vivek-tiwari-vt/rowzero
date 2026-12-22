"use client";

import type { UptimeRow } from "@/lib/charts";
import { ChartCard } from "../ChartCard";
import { UptimeBars } from "../UptimeBars";
import { sampleWords } from "./words";

const bars = (share: (i: number) => number | null, count = 60) => Array.from({ length: count }, (_, i) => ({ at: new Date(Date.UTC(2026, 11, 21, 10, i)).toISOString(), share: share(i) }));
const ROWS: UptimeRow[] = [
  { id: "api", label: "The service", state: "Running", tone: "safe", bars: bars(() => 1) },
  { id: "gpu", label: "A very long name for a part nobody could shorten: the graphics card that scores orders", state: "Slow", tone: "warn", bars: bars((i) => (i > 50 ? 0.5 : i === 30 ? 0 : 1)) },
  { id: "mail", label: "Email", state: "Not connected", tone: "neutral", bars: bars(() => null) },
  { id: "new", label: "Just added", state: "Down", tone: "critical", bars: bars(() => 0, 1) },
];

export function UptimeBarsSample() {
  return (
    <ChartCard words={sampleWords("One part has been slow for ten minutes", "Each part's last checks, one a minute.", "One thin bar is one check, oldest on the left. A hollow bar was not checked.", ["Part", "State"], ROWS.map((r) => [r.label, r.state]))}>
      {() => <UptimeBars rows={ROWS} />}
    </ChartCard>
  );
}
