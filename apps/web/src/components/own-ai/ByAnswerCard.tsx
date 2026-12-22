import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { byAnswerFinding } from "@/lib/own-ai/findings";

const SHOWN = 8;

/** The score for each answer, worst first: the worst is what the title talks about. */
export function ByAnswerCard({ rows }: { rows: readonly { id: string; label: string; value: number }[] }) {
  const worst = [...rows].sort((a, b) => a.value - b.value);
  return (
    <ChartCard
      words={{
        finding: byAnswerFinding(worst),
        shows: worst.length > SHOWN ? `The score for each answer on its own. The ${SHOWN} lowest of ${worst.length} are here; full size shows all.` : "The score for each answer on its own, worst first.",
        howToRead: "A full bar is every one of that answer found, and nothing else taken for it.",
        source: "The same exam, counted one answer at a time.",
        table: { head: ["Answer", "Score"], rows: worst.map((r) => [r.label, Math.round(r.value)]) },
      }}
    >
      {(size) => <BarRows rows={size === "full" ? worst : worst.slice(0, SHOWN)} max={100} format="score" lead={worst[0]?.id} />}
    </ChartCard>
  );
}
