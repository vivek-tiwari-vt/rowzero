import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { ButtonLink } from "@/components/ui/Button";
import type { JobBoard, WorkflowRun } from "@/lib/api/types";
import { contestRows, ladderRows, type Holder } from "@/lib/models/board";
import { dayTime } from "@/lib/when";

interface Props {
  board: JobBoard;
  runs: readonly WorkflowRun[];
  question: string;
  holder: Holder;
  href: string;
}

const MOST = 3;

/** One job: who does it now, how well, and the best of the newest contest. */
export function JobCard({ board, runs, question, holder, href }: Props) {
  const entries = contestRows(board, runs);
  const rows = entries.length ? entries.slice(0, MOST) : ladderRows(board, MOST);
  const count = entries.length || board.models.length;
  return (
    <ChartCard
      height={160}
      empty={rows.length ? null : "The models made for this job will be ranked here."}
      words={{
        finding: `${question}${question.endsWith("?") ? "" : "."} ${holder.score !== null ? `${Math.round(holder.score)} out of 100.` : board.job === "new_kind" ? "No exam is possible." : "Not examined yet."}`,
        shows: `${holder.name ? `${holder.name} does it now${holder.since ? `, since ${dayTime(holder.since)}` : ""}.` : "Nothing does this job yet."}${holder.score !== null ? " The figure is its final exam." : board.job === "new_kind" ? " The checks hide one problem at a time instead." : ""}`,
        howToRead: "Further right is better. The thin line is how far a score moved between checks.",
        source: count ? `The best ${rows.length} of ${count} that learned this job, by checks on rows held back in turn.` : "",
        table: { head: ["Model", "Score", "Low", "High"], rows: rows.map((r) => [r.label, Math.round(r.value), Math.round(r.low), Math.round(r.high)]) },
      }}
      controls={
        <ButtonLink href={href} className="self-start">
          Open this job
        </ButtonLink>
      }
    >
      {() => <ScoreLadder rows={rows} domain={[0, 100]} />}
    </ChartCard>
  );
}
