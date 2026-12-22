import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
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
  const finding = `${question}${question.endsWith("?") ? "" : "."} ${holder.score !== null ? `${Math.round(holder.score)} out of 100.` : board.job === "new_kind" ? "No exam is possible." : "Not examined yet."}`;
  const shows = `${holder.name ? `${holder.name} does it now${holder.since ? `, since ${dayTime(holder.since)}` : ""}.` : "Nothing does this job yet."}${holder.score !== null ? " The figure is its final exam." : board.job === "new_kind" ? " The checks hide one problem at a time instead." : ""}`;
  const open = (
    <ButtonLink href={href} className="self-start">
      Open this job
    </ButtonLink>
  );
  // No chart frame around nothing: who does the job, one sentence and the way in.
  if (!rows.length)
    return (
      <Card>
        <h3 className="break-words text-title font-semibold">{finding}</h3>
        <p className="text-dense text-secondary">{shows}</p>
        <p className="text-dense text-muted">The models made for this job will be ranked here.</p>
        {open}
      </Card>
    );
  return (
    <ChartCard
      height={160}
      words={{
        finding,
        shows,
        howToRead: "Further right is better. The thin line is how far a score moved between checks.",
        source: count ? `The best ${rows.length} of ${count} that learned this job, by checks on rows held back in turn.` : "",
        table: { head: ["Model", "Score", "Low", "High"], rows: rows.map((r) => [r.label, Math.round(r.value), Math.round(r.low), Math.round(r.high)]) },
      }}
      controls={open}
    >
      {() => <ScoreLadder rows={rows} domain={[0, 100]} />}
    </ChartCard>
  );
}
