"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { NoFigures } from "@/components/site/NoFigures";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { useContest } from "@/hooks/useFront";
import { utcStamp } from "@/lib/format";

const OWN_STEPS = ["Gathers your examples", "Sets some aside for a final exam", "Shows the cost and waits for a yes", "Trains on a Nebius GPU", "Opens it only if it passes"];
const MODEL_STEPS = ["Collects and cleans rows", "Tries several kinds of model", "Puts the best one to a final exam", "Tries it on past orders", "Asks before it goes live"];

const Steps = ({ steps }: { steps: readonly string[] }) => (
  <ol className="flex flex-col text-base">
    {steps.map((step, index) => (
      <li key={step} className="flex gap-3 border-t py-2">
        <span aria-hidden className="num w-4 shrink-0 text-muted">
          {index + 1}
        </span>
        {step}
      </li>
    ))}
  </ol>
);

/** The two things that learn from your own data: the last real contest of models, and the steps of the other. */
export function Builds({ slug }: { slug: string }) {
  const runs = useContest(slug);
  const contest = runs.data?.contest;
  return (
    <Section title="What it builds by itself" line="Two things that learn from your own data.">
      {/* Shared rows, so both lists start on one line however the sentences above them wrap. */}
      <div className="grid grid-cols-1 gap-x-12 gap-y-6 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-2 lg:col-span-5 lg:row-span-3 lg:grid lg:grid-rows-subgrid">
          <h3 className="text-base font-semibold">An AI of your own, for one job</h3>
          <p className="text-dense text-secondary">A small AI trained on your examples, with the cost shown before anything is spent.</p>
          <Steps steps={OWN_STEPS} />
        </div>
        <div className="flex min-w-0 flex-col gap-2 lg:col-span-7 lg:row-span-3 lg:grid lg:grid-rows-subgrid">
          <h3 className="text-base font-semibold">A better model, from your examples</h3>
          <p className="text-dense text-secondary">New against the one before, on orders neither learned from.</p>
          {runs.error && !runs.data ? (
            <NoFigures onRetry={runs.reload} />
          ) : !runs.data ? (
            <Skeleton className="needs-script h-band" />
          ) : contest ? (
            <ChartCard
              words={{
                finding: contest.finding,
                shows: "Score out of 100 on the final exam.",
                howToRead: `Each dot is one model's score; further right is better.${contest.rows.some((row) => row.isLive) ? " The marked one is in use." : ""}`,
                source: `The demo shop's last run for a better model, ${utcStamp(contest.at)}. Made-up data.`,
                table: { head: ["Model", "Score"], rows: contest.rows.map((row) => [row.label, Math.round(row.value)]) },
              }}
            >
              {() => <ScoreLadder rows={contest.rows} domain={[0, 100]} />}
            </ChartCard>
          ) : (
            <div className="flex flex-col gap-2">
              <Steps steps={MODEL_STEPS} />
              <p className="text-dense text-secondary">The demo shop has not run this yet. These are its steps.</p>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
