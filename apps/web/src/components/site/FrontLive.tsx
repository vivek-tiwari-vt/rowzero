"use client";

import type { ReactNode } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { Squares } from "@/components/charts/Squares";
import { LiveNow } from "@/components/site/LiveNow";
import { Stages } from "@/components/site/Stages";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import { useShowcase, useShowcaseContext } from "@/hooks/useFront";
import { CHART_HEIGHT } from "@/lib/charts";
import { usd, utcStamp } from "@/lib/format";
import { count } from "@/lib/front";
import { problemOf, wordsFor } from "@/lib/labels";

const SLUG = "fintech_checkout";

/** The parts of the front page that read the demo: the live part, two charts, and `children` between them and what it builds. */
export function FrontLive({ children }: { children: ReactNode }) {
  const showcase = useShowcase(SLUG);
  const { detail, insights } = showcase.data ?? { detail: null, insights: null };
  const context = useShowcaseContext(SLUG, showcase.data);
  const examples = detail?.anchors.filter((anchor) => anchor.is_enabled) ?? [];
  const problems = context && insights ? insights.problems.filter((row) => row.problem !== "fine" && row.orders > 0).sort((a, b) => b.at_stake_usd - a.at_stake_usd) : [];
  const source = insights?.first_at && insights.last_at ? `The ${count(insights.orders, "order")} the demo shop has had, from ${utcStamp(insights.first_at)} to ${utcStamp(insights.last_at)}.` : "The demo shop's stored orders.";
  const failed = showcase.data ? null : showcase.error;

  return (
    <>
      <LiveNow loaded={showcase.data !== null} recent={detail?.recent_decisions} kpis={detail?.kpis} context={context} failed={failed !== null} onRetry={showcase.reload} />

      {failed ? null : (
        <Section title="What happened so far">
          <div className="needs-script">
            <CardRow>
              <Stages insights={insights} context={context} noun={wordsFor(SLUG).noun} source={source} />
              <ChartCard
                height={CHART_HEIGHT.high}
                waiting={context ? null : { kind: "rows", rows: 4 }}
                empty={context && problems.length === 0 ? "No order has looked wrong yet." : null}
                words={{
                  finding: context && problems[0] ? `${problemOf(context.words, problems[0].problem).name} puts the most money at stake` : "",
                  shows: "Money at stake, by what looked wrong.",
                  howToRead: "The longer the bar, the more money is on orders with that problem.",
                  source,
                  table: { head: ["Problem", "At stake", "Orders"], rows: context ? problems.map((row) => [problemOf(context.words, row.problem).name, usd(row.at_stake_usd), row.orders]) : [] },
                }}
              >
                {() =>
                  context ? (
                    <div style={{ minHeight: CHART_HEIGHT.high }}>
                      <BarRows format="usd" height={CHART_HEIGHT.high} rows={problems.slice(0, 6).map((row) => ({ id: row.problem, label: problemOf(context.words, row.problem).name, value: row.at_stake_usd, color: context.colorOf(row.problem) }))} />
                    </div>
                  ) : null
                }
              </ChartCard>
            </CardRow>
          </div>
        </Section>
      )}

      {children}

      <Section title="What it builds by itself" line="Two things that learn from your own data. Their screens in the app are still being built.">
        <CardRow>
          <div className="flex flex-col gap-2">
            <h3 className="text-base font-semibold">A better model, from your examples</h3>
            <p className="text-dense text-secondary">It collects and cleans rows, tries several kinds of model and puts the best one to a final exam.</p>
            {failed ? null : (
              <div className="needs-script flex-1">
                <ChartCard
                  waiting={detail ? null : { kind: "rows", rows: 4 }}
                  words={{
                    finding: detail ? `The demo shop has ${count(examples.length, "example")}` : "",
                    shows: "Examples it learns from, by what each one is.",
                    howToRead: "The longer the bar, the more examples of that kind it has.",
                    source: "The demo shop's examples in use.",
                    table: { head: ["Kind", "Examples"], rows: context ? context.classes.map((name) => [problemOf(context.words, name).name, examples.filter((a) => a.assigned_label === name).length]) : [] },
                  }}
                >
                  {() =>
                    context ? (
                      <div style={{ minHeight: CHART_HEIGHT.mid }}>
                        <BarRows format="count" rows={context.classes.map((name) => ({ id: name, label: problemOf(context.words, name).name, value: examples.filter((a) => a.assigned_label === name).length, color: context.colorOf(name) }))} />
                      </div>
                    ) : null
                  }
                </ChartCard>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-base font-semibold">An AI of your own, for one job</h3>
            <p className="text-dense text-secondary">A small AI trained on your examples, with the cost shown before anything is spent.</p>
            {failed ? null : (
              <div className="needs-script flex-1">
                <ChartCard
                  waiting={insights ? null : { kind: "rows", rows: 4 }}
                  empty={insights && insights.orders === 0 ? "No order has been checked yet." : null}
                  words={{
                    finding: insights ? `${insights.known_outcomes} of ${count(insights.orders, "order")} ${insights.orders === 1 ? "has" : "have"} an ending it could learn from` : "",
                    shows: "Orders whose true ending is known, out of 100.",
                    howToRead: "Each filled square is one order in a hundred whose ending is known.",
                    source,
                    table: { head: ["Orders", "Count"], rows: insights ? [["Ending known", insights.known_outcomes], ["Not known", insights.orders - insights.known_outcomes]] : [] },
                  }}
                >
                  {() =>
                    insights ? (
                      <div style={{ minHeight: CHART_HEIGHT.mid }}>
                        <Squares data={{ filled: Math.round((100 * insights.known_outcomes) / Math.max(1, insights.orders)), color: "series-1", filledLabel: "have a known ending", emptyLabel: "do not yet" }} />
                      </div>
                    ) : null
                  }
                </ChartCard>
              </div>
            )}
          </div>
        </CardRow>
      </Section>
    </>
  );
}
