"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { OrderLine } from "@/components/data/OrderLine";
import { Stages } from "@/components/site/Stages";
import { NoFigures } from "@/components/site/NoFigures";
import { Section } from "@/components/ui/Section";
import { useShowcase, useShowcaseContext } from "@/hooks/useFront";
import { useStable } from "@/hooks/useWatch";
import { CHART_HEIGHT } from "@/lib/charts";
import { usd } from "@/lib/format";
import { problemOf, wordsFor } from "@/lib/labels";
import { withBusiness } from "@/lib/pages";

/** One demo business as the API holds it: where its money is at stake, and its latest orders. */
export function Industry({ slug }: { slug: string }) {
  const showcase = useShowcase(slug);
  const { detail, insights } = showcase.data ?? { detail: null, insights: null };
  const context = useShowcaseContext(slug, showcase.data);
  const router = useRouter();
  const open = useStable((id: string) => router.push(withBusiness(`/app/orders?order=${id}`, slug)));
  const { noun } = wordsFor(slug);
  const problems = insights ? insights.problems.filter((row) => row.problem !== "fine" && row.orders > 0).sort((a, b) => b.at_stake_usd - a.at_stake_usd) : [];
  if (showcase.error && !showcase.data) return <NoFigures onRetry={showcase.reload} />;
  return (
    <div className="needs-script flex flex-col gap-12">
      <Section title="What happened to each one">
        <Stages insights={insights} context={context} noun={noun} source={`Every stored ${noun.one} of this made-up business.`} />
      </Section>
      <Section title="Where the money is at stake" line="This business is made up, and so are its figures.">
        <ChartCard
          height={CHART_HEIGHT.high}
          waiting={context ? null : { kind: "rows", rows: 4 }}
          empty={context && problems.length === 0 ? "Nothing has looked wrong yet." : null}
          words={{
            finding: context && problems[0] ? `${problemOf(context.words, problems[0].problem).name} puts the most money at stake` : "",
            shows: "Money at stake, by what looked wrong.",
            howToRead: "The longer the bar, the more money is on that problem.",
            source: `Every stored ${noun.one} of this demo business.`,
            table: { head: ["Problem", "At stake"], rows: context ? problems.map((row) => [problemOf(context.words, row.problem).name, usd(row.at_stake_usd)]) : [] },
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
      </Section>
      {context && detail && detail.recent_decisions.length > 0 ? (
        <Section title="Latest" actions={<Link href={`/app?ws=${slug}`} className="lone-link text-dense">Open this business in the app</Link>}>
          <ul>
            {detail.recent_decisions.slice(0, 5).map((order) => (
              <li key={order.id} className="border-t">
                <OrderLine order={order} context={context} onOpen={open} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
