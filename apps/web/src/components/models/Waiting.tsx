import { ChartCard } from "@/components/charts/ChartCard";

/** The card that is coming, at its size, so nothing jumps. */
export function Waiting({ shows }: { shows: string }) {
  return (
    <ChartCard height={160} waiting={{ kind: "rows" }} words={{ finding: "", shows, howToRead: "", source: "", table: { head: [], rows: [] } }}>
      {() => null}
    </ChartCard>
  );
}
