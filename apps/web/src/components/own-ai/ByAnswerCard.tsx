import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { BARS_SHOWN, byAnswerFinding, count, learnedLine } from "@/lib/own-ai/findings";

/** The score for each answer, worst first: the worst is what the title talks about. */
export function ByAnswerCard({ rows, learned }: { rows: readonly { id: string; label: string; value: number }[]; learned: Readonly<Record<string, number>> }) {
  const worst = [...rows].sort((a, b) => a.value - b.value).map((row) => ({ ...row, note: learned[row.id] === undefined ? undefined : `Learned from ${count(learned[row.id], "example")}` }));
  return (
    <ChartCard
      words={{
        finding: byAnswerFinding(worst),
        shows: worst.length > BARS_SHOWN ? `The score for each answer on its own. The ${BARS_SHOWN} lowest of ${worst.length} are here; full size shows all.` : "The score for each answer on its own, worst first.",
        howToRead: ["A full bar is every one of that answer found, and nothing else taken for it.", learnedLine(learned)].filter(Boolean).join(" "),
        source: "The same exam, counted one answer at a time.",
        table: Object.keys(learned).length
          ? { head: ["Answer", "Score", "Learned from"], rows: worst.map((r) => [r.label, Math.round(r.value), learned[r.id] ?? "Not recorded"]) }
          : { head: ["Answer", "Score"], rows: worst.map((r) => [r.label, Math.round(r.value)]) },
      }}
    >
      {(size) => <BarRows rows={size === "full" ? worst : worst.slice(0, BARS_SHOWN)} max={100} format="score" lead={worst[0]?.id} />}
    </ChartCard>
  );
}
