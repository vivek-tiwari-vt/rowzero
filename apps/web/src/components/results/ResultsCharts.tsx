import { memo } from "react";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Insights } from "@/lib/api/types";
import { shownOf, type Filter } from "@/lib/findings/results";
import type { Moment } from "@/lib/layout/moments";
import { Cost } from "./Cost";
import { Fixes } from "./Fixes";
import { Honesty } from "./Honesty";
import { Journey } from "./Journey";
import { Outcomes } from "./Outcomes";
import { Totals } from "./Totals";
import { Trends } from "./Trends";
import { Values } from "./Values";
import { Worth } from "./Worth";
import type { ResultsData } from "./shared";

interface Props {
  context: OrderContext;
  insights: Insights | null;
  failed: boolean;
  /** How many of the newest; 0 is all. */
  newest: number;
  filter: Filter;
  onFilter: (picked: Filter) => void;
  moments: readonly Moment[];
  onOpen: (id: string) => void;
}

/** Every figure of Results. Memoised: each checked order sends several live events, and only new figures or a choice may redraw this. */
export const ResultsCharts = memo(function ResultsCharts({ context, insights, failed, newest, filter, onFilter, moments, onOpen }: Props) {
  const points = insights?.points ?? [];
  const { noun } = context.words;
  const data: ResultsData = {
    context,
    insights,
    failed,
    filter,
    onFilter,
    shown: shownOf(points, newest || null, filter),
    without: (...own) => shownOf(points, newest || null, Object.fromEntries(Object.entries(filter).filter(([key]) => !own.includes(key as keyof Filter)))),
  };
  const whole = `Over every stored ${noun.one}; the range and the filter above do not change these.`;

  return (
    <>
      <Section title="Is it paying off?" line="What the fixes it started are expected to be worth. This is not money received.">
        <Totals data={data} />
        <CardRow>
          <Worth data={data} moments={moments} onOpen={onOpen} />
          <Journey data={data} />
        </CardRow>
      </Section>
      <Section title="What keeps going wrong" line="The problems that put the most money at stake, and whether they are growing.">
        <CardRow>
          <Cost data={data} />
          <Trends data={data} />
        </CardRow>
        <Outcomes data={data} moments={moments} />
      </Section>
      <Section title="Which fix is worth it" line={whole}>
        <Fixes data={data} />
      </Section>
      <Section title="Why, and how sure" line={whole}>
        <CardRow>
          <Values data={data} />
          <Honesty data={data} />
        </CardRow>
      </Section>
    </>
  );
});
