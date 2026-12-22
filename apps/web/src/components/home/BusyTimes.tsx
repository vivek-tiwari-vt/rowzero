import { memo } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { EventStrip } from "@/components/charts/EventStrip";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Insights } from "@/lib/api/types";
import { busyTimesFinding, busyWindow } from "@/lib/findings/home";
import { problemOf, rowName } from "@/lib/labels";
import { FINE } from "@/lib/orders/filter";

/** As tall as the strip draws itself, so nothing moves when it arrives. */
export const STRIP_HEIGHT = 120;

interface Props {
  context: OrderContext;
  insights: Insights | null;
  failed: boolean;
  onOpen: (decisionId: string) => void;
}

/** When the newest orders came in, one dot each, coloured by what each looks like. */
export const BusyTimes = memo(function BusyTimes({ context, insights, failed, onOpen }: Props) {
  const { words } = context;
  const { noun } = words;
  const { shown, from, to } = busyWindow(insights?.points ?? []);
  const nameOf = (problem: string) => (problem === FINE ? "Fine" : problemOf(words, problem).short);
  const colorOf = (problem: string) => context.colorOf(problem === FINE ? "" : problem);
  const events = shown.map(({ point, at }) => ({ id: point.decision_id, at, color: colorOf(point.problem), label: `${rowName(words, point.external_row_id)}, ${nameOf(point.problem)}` }));
  const isWaiting = !insights && !failed;
  // While waiting, the problems the business knows hold the legend's place.
  const problems = isWaiting ? context.classes.filter((one) => !context.safe.includes(one)).concat(FINE) : [...new Set(shown.map(({ point }) => point.problem))];

  return (
    <ChartCard
      height={STRIP_HEIGHT}
      waiting={isWaiting ? { kind: "bars" } : null}
      empty={isWaiting || events.length ? null : insights ? `Each ${noun.one} becomes a dot here when it comes in.` : "The figures could not be loaded."}
      legend={problems.map((problem) => ({ label: nameOf(problem), color: colorOf(problem) }))}
      words={{
        finding: isWaiting ? "" : failed ? `When ${noun.many} came in` : busyTimesFinding(shown.map((one) => one.at), noun),
        shows: `When the newest ${noun.many} came in.`,
        howToRead: `Each dot is one ${noun.one}, placed at the time it came in; dots stacked up came together. A dot opens its ${noun.one}.`,
        source: `The newest ${events.length} of ${insights?.points.length ?? 0} stored ${noun.many}.`,
        table: { head: [noun.id, "Came in (UTC)"], rows: events.map((event) => [event.label, new Date(event.at).toISOString().slice(11, 19)]) },
      }}
    >
      {() => <EventStrip events={events} from={from} to={to} onPick={onOpen} />}
    </ChartCard>
  );
});
