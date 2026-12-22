"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { LiveLine } from "@/components/charts/LiveLine";
import { OrderLine } from "@/components/data/OrderLine";
import { Stages } from "@/components/site/Stages";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useStable } from "@/hooks/useWatch";
import { useWorkspaceStream } from "@/hooks/useWorkspaceStream";
import type { Decision, Insights, WorkspaceKpis } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { usd, utcStamp } from "@/lib/format";
import { count, stakeFinding, stakeLead, stakePoints } from "@/lib/front";
import { problemOf, rowName, wordsFor } from "@/lib/labels";
import { orderWhen } from "@/lib/orders/describe";
import { withBusiness } from "@/lib/pages";

/** About the height of one order line, held while it loads. */
const LINE = 140;

interface Props {
  slug: string;
  loaded: boolean;
  insights: Insights | null;
  recent: Decision[] | undefined;
  kpis: WorkspaceKpis | undefined;
  context: OrderContext | null;
}

/** The demo shop so far: where its orders went, where the money is, and the orders as they are decided. */
export function WhatHappened({ slug, loaded, insights, recent, kpis, context }: Props) {
  const router = useRouter();
  // Only this part of the front page listens to the stream, so only it redraws.
  const { state } = useWorkspaceStream(slug, recent, kpis);
  const points = useMemo(() => (context ? stakePoints(state.decisions, (order) => rowName(context.words, order.external_row_id)) : []), [state.decisions, context]);
  const open = useStable((id: string) => router.push(withBusiness(`/app/orders?order=${id}`, slug)));
  const problems = context && insights ? insights.problems.filter((row) => row.problem !== "fine" && row.orders > 0).sort((a, b) => b.at_stake_usd - a.at_stake_usd) : [];
  const source = insights?.first_at && insights.last_at ? `The ${count(insights.orders, "order")} the demo shop has had, from ${utcStamp(insights.first_at)} to ${utcStamp(insights.last_at)}.` : "The demo shop's stored orders.";

  return (
    <Section title="What happened so far" line="Real orders of the demo shop, a made-up business with made-up buyers.">
      <div className="needs-script flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <Stages insights={insights} context={context} noun={wordsFor(slug).noun} source={source} />
          </div>
          <div className="min-w-0 lg:col-span-5">
            <ChartCard
              height={CHART_HEIGHT.high}
              waiting={context ? null : { kind: "rows", rows: 4 }}
              empty={context && problems.length === 0 ? "No order has looked wrong yet." : null}
              words={{
                finding: context && problems[0] ? stakeLead(problemOf(context.words, problems[0].problem).name) : "",
                shows: "Money at stake, by what looked wrong.",
                howToRead: "The longer the bar, the more money is on orders with that problem.",
                source,
                table: { head: ["Problem", "At stake", "Orders"], rows: context ? problems.map((row) => [problemOf(context.words, row.problem).name, usd(row.at_stake_usd), row.orders]) : [] },
              }}
            >
              {() =>
                context ? (
                  <div style={{ minHeight: CHART_HEIGHT.high }}>
                    <BarRows fills format="usd" height={CHART_HEIGHT.high} rows={problems.slice(0, 6).map((row) => ({ id: row.problem, label: problemOf(context.words, row.problem).name, value: row.at_stake_usd, color: context.colorOf(row.problem) }))} />
                  </div>
                ) : null
              }
            </ChartCard>
          </div>
        </div>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <ChartCard
              height={CHART_HEIGHT.high}
              waiting={loaded ? null : { kind: "line" }}
              empty={loaded && points.length === 0 ? "The line starts with the first order that comes in." : null}
              words={{
                finding: loaded ? stakeFinding(usd(points.at(-1)?.total ?? 0), points.length) : "",
                shows: "Money on orders that may go wrong, added up.",
                howToRead: "Each step to the right is one order; the dot is the newest. It rises when an order may go wrong. Times are UTC.",
                source: "The latest orders of the demo shop.",
                table: { head: ["Order", "Total so far"], rows: points.slice(-40).map((point) => [point.label, usd(point.total)]) },
              }}
            >
              {(size) => <LiveLine points={points} format="usd" names={{ total: "At stake so far", step: "This order" }} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.high} />}
            </ChartCard>
          </div>
          <ul className="flex min-w-0 flex-col lg:col-span-5">
            {context
              ? state.decisions.slice(0, 3).map((order) => (
                  <li key={order.id} className="min-w-0 border-t" style={{ minHeight: LINE }} title={orderWhen(context.words, order)}>
                    <OrderLine order={order} context={context} onOpen={open} />
                  </li>
                ))
              : [0, 1, 2].map((index) => (
                  <li key={index} className="flex min-w-0 flex-col gap-2 border-t py-3" style={{ minHeight: LINE }}>
                    <Skeleton />
                    <Skeleton />
                    <Skeleton />
                  </li>
                ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}
