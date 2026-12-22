import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { Section } from "@/components/ui/Section";
import type { JobBoard, WorkflowRun } from "@/lib/api/types";
import type { LadderRow } from "@/lib/charts";
import { contestLine, contestRows, ladderFinding, ladderRows, satLine } from "@/lib/models/board";

const tableOf = (rows: readonly LadderRow[]) => ({ head: ["Model", "Known as", "Score", "Low", "High"], rows: rows.map((r) => [r.label, r.note ?? "", Math.round(r.value), Math.round(r.low), Math.round(r.high)]) });

export function Contest({ board, runs }: { board: JobBoard; runs: readonly WorkflowRun[] }) {
  const entries = contestRows(board, runs);
  const winners = ladderRows(board);
  const sat = satLine(board);
  // One winner alone is already the first row of the contest above it.
  const showsWinners = !entries.length || winners.length > 1;
  return (
    <Section title="The contest" line={contestLine(board.job)}>
      {entries.length ? (
        <ChartCard
          height={entries.length * 48}
          words={{
            finding: ladderFinding(entries),
            shows: `All ${entries.length} that took part in the newest contest, best first. Under each is the name engineers use.`,
            howToRead: "Further right is better. The thin line runs from the lower to the higher end of the repeated checks; where two lines overlap, the difference may be luck.",
            source: board.job === "new_kind" ? "Each problem hidden from learning in turn, once." : "Repeated checks on rows held back in turn. NVIDIA's model gets one round of five checks, the others two.",
            table: tableOf(entries),
          }}
        >
          {() => <ScoreLadder rows={entries} domain={[0, 100]} notes />}
        </ChartCard>
      ) : null}
      {showsWinners ? (
        <ChartCard
          height={Math.max(160, winners.length * 48)}
          empty={winners.length ? null : "Make a better one, and the winner is ranked here."}
          words={{
            finding: entries.length ? `The winners of ${winners.length} contests` : ladderFinding(winners),
            shows: "Every model kept for this job, best first.",
            howToRead: "Further right is better. The thin line runs from the lower to the higher end of the repeated checks. The live one says so.",
            source: "Repeated checks on rows held back in turn. Only the winner of each contest is kept.",
            table: tableOf(winners),
          }}
        >
          {() => <ScoreLadder rows={winners} domain={[0, 100]} notes />}
        </ChartCard>
      ) : null}
      {sat ? <p className="num max-w-prose text-dense text-secondary">{sat}</p> : null}
    </Section>
  );
}
