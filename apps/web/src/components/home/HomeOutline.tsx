import { ChartCard } from "@/components/charts/ChartCard";
import type { Waiting } from "@/components/charts/Silhouette";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import { STRIP_HEIGHT } from "./BusyTimes";
import { Figures } from "./Figures";
import { OrderGrid } from "./OrderGrid";

const NOUN = { one: "order", many: "orders" };

function chart(waiting: Waiting, message: string | null, height?: number) {
  return (
    <ChartCard
      height={height}
      waiting={message ? null : waiting}
      empty={message ? "Not loaded." : null}
      words={{ finding: message ? "Not loaded" : "", shows: "\u00a0", howToRead: "", source: "", table: { head: [], rows: [] } }}
    >
      {() => null}
    </ChartCard>
  );
}

/** The page's sections before the business is known; `message` says why they stay empty. */
export function HomeOutline({ slug, message }: { slug: string; message: string | null }) {
  const orders = (count: number, columns: 2 | 3) => (message ? null : <OrderGrid orders={null} count={count} columns={columns} />);
  return (
    <div className="contents" aria-busy={message ? undefined : true}>
      {message ? <p className="text-base text-secondary">{message}</p> : null}
      <Section title="Needs your OK">{orders(3, 3)}</Section>
      <Section title="What happened" line={"\u00a0"}>
        <Figures insights={null} orders={null} failed={message !== null} noun={NOUN} slug={slug} />
        <CardRow>
          {chart({ kind: "line" }, message)}
          {chart({ kind: "cells", rows: 3, columns: 4 }, message)}
        </CardRow>
        {chart({ kind: "bars" }, message, STRIP_HEIGHT)}
      </Section>
      <Section title="Done on its own" line={"\u00a0"}>
        {null}
      </Section>
      <Section title="Latest orders">{orders(6, 2)}</Section>
    </div>
  );
}
