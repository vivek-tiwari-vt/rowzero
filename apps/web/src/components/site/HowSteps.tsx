"use client";

import { useState, type ReactNode } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { LimitDots } from "@/components/charts/LimitDots";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { OrderCard } from "@/components/data/OrderCard";
import { OrderChance } from "@/components/data/OrderChance";
import { OrderFixes } from "@/components/data/OrderFixes";
import { NoFigures } from "@/components/site/NoFigures";
import { Skeleton } from "@/components/ui/Skeleton";
import { useContest, useShowcase, useShowcaseContext } from "@/hooks/useFront";
import { utcStamp } from "@/lib/format";
import { limitFinding } from "@/lib/front";
import { snapLimit } from "@/lib/layout/limit";
import { fixName } from "@/lib/orders/describe";
import { STEPS } from "@/lib/site";

const SLUG = "fintech_checkout";

const PARTS = [
  "An order comes in from your table or your shop. Personal details are hidden before it is stored.",
  "A model made for tables compares the order with examples whose ending a person has confirmed. It says what may go wrong and how sure it is.",
  "Each thing that can be changed is tried on the order. A fix's worth is what it is expected to keep safe, less what it costs.",
  "It may only watch, ask you first, or act alone up to a sum you set. No rule or limit starts a fix above $500. One switch stops everything.",
  "When you say what an order really was, it keeps that as an example. With enough of them it can learn a new model, which has to sit a final exam.",
];

/** Each step as a row: the words on the left, the picture of that step for one stored order on the right. */
export function HowSteps() {
  const showcase = useShowcase(SLUG);
  const context = useShowcaseContext(SLUG, showcase.data);
  const runs = useContest(SLUG);
  const [dragged, setLimit] = useState<number | null>(null);
  const detail = showcase.data?.detail;
  const orders = detail?.recent_decisions ?? [];
  const order = orders.find((one) => one.recommended_action) ?? orders[0];
  const contest = runs.data?.contest;
  const dots = context
    ? orders.flatMap((one) => (one.recommended_action ? [{ id: one.id, label: fixName(context.words, one.recommended_action), cost: one.recommended_action.total_cost_usd, worth: one.recommended_action.delta_ev_usd }] : [])).slice(0, 40)
    : [];
  // Whole dollars, as the chart under this title counts them.
  const limit = snapLimit(dragged ?? detail?.policy.auto_approve_max_cost_usd ?? 0, 500);

  // Without an order the first row says so, once; nothing is said under the page's own error line.
  const waiting = showcase.data || showcase.error ? null : <Skeleton className="h-band" />;
  const noOrder = showcase.data ? <p className="text-base text-secondary">No order has been checked yet.</p> : waiting;
  const pictures: ReactNode[] =
    order && context
      ? [
          <OrderCard key="arrives" order={order} context={context} isStill />,
          <OrderChance key="checked" order={order} context={context} isStill />,
          <OrderFixes key="priced" order={order} context={context} />,
          <ChartCard
            key="approve"
            words={{
              finding: limitFinding(dots, limit),
              shows: "Recent fixes by what they cost and are worth.",
              howToRead: "Dots left of the line would start alone, the rest would wait for you. Dragging it here changes nothing.",
              source: "The latest orders of the demo shop.",
              table: { head: ["Fix", "Cost, $", "Worth, $"], rows: dots.map((dot) => [dot.label, Math.round(dot.cost), Math.round(dot.worth)]) },
            }}
            empty={dots.length ? null : "Priced fixes will stand here."}
          >
            {() => <LimitDots dots={dots} limit={limit} onLimit={setLimit} max={500} />}
          </ChartCard>,
        ]
      : [noOrder, waiting, waiting, waiting];
  // The runs are a request of their own, with their own waiting and failing.
  pictures[4] =
    runs.error && !runs.data ? (
      <NoFigures onRetry={runs.reload} />
    ) : !runs.data ? (
      <Skeleton className="h-band" />
    ) : contest ? (
      <ChartCard
        words={{
          finding: contest.finding,
          shows: "A new model against the one before, score out of 100.",
          howToRead: `Each dot is one model's score on the final exam; further right is better.${contest.rows.some((row) => row.isLive) ? " The marked one is in use." : ""}`,
          source: `The demo shop's last run for a better model, ${utcStamp(contest.at)}.`,
          table: { head: ["Model", "Score"], rows: contest.rows.map((row) => [row.label, Math.round(row.value)]) },
        }}
      >
        {() => <ScoreLadder rows={contest.rows} domain={[0, 100]} />}
      </ChartCard>
    ) : (
      <p className="text-base text-secondary">The demo shop has not sat a new final exam yet, so there is no new model to compare.</p>
    );

  return (
    <div className="flex flex-col gap-12">
      {showcase.error && !showcase.data ? <NoFigures onRetry={showcase.reload} /> : null}
      {PARTS.map((line, index) => (
        <section key={STEPS[index]!.id} aria-labelledby={`how-${STEPS[index]!.id}`} className="grid grid-cols-1 gap-x-12 gap-y-4 border-t pt-6 lg:grid-cols-12">
          <div className="flex flex-col gap-2 lg:col-span-5">
            <h2 id={`how-${STEPS[index]!.id}`} className="text-title font-semibold">
              {STEPS[index]!.label}
            </h2>
            <p className="text-base">{line}</p>
          </div>
          <div className="needs-script min-w-0 lg:col-span-7">{pictures[index]}</div>
        </section>
      ))}
    </div>
  );
}
