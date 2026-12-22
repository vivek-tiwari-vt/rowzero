"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { ShowOlder } from "@/components/data/ShowOlder";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { SidePanel } from "@/components/shell/SidePanel";
import { useInsights } from "@/hooks/useInsights";
import { useOlderOrders } from "@/hooks/useOlderOrders";
import { useOrder } from "@/hooks/useOrder";
import { useOrderContext } from "@/hooks/useOrderContext";
import { useRemembered } from "@/hooks/useRemembered";
import { orderTitle } from "@/lib/orders/describe";
import { chooseDots, chooseProblem, isChoosing, matches, NOTHING_CHOSEN, problemKey, type Chosen } from "@/lib/orders/filter";
import { pageAt, pageName } from "@/lib/pages";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { ChosenLine } from "./ChosenLine";
import { OrderCharts } from "./OrderCharts";
import { OrderPanel } from "./OrderPanel";
import { OrderTable } from "./OrderTable";

/** Orders (docs/03 3.4): two linked charts, the table, and one order beside it. Keyed by business, so nothing carries over. */
export function OrdersScreen() {
  const { activeSlug } = useWorkspace();
  return <Orders key={activeSlug} slug={activeSlug} />;
}

function Orders({ slug }: { slug: string }) {
  const { state, start } = useStream();
  const { insights, error, reload } = useInsights(slug, state.decisions[0]?.id);
  const context = useOrderContext(insights);
  const [chosen, setChosen] = useState<Chosen>(NOTHING_CHOSEN);
  const asked = useSearchParams().get("order");
  const [openId, setOpen] = useState<string | null>(asked);
  const [seenAsked, setSeenAsked] = useState(asked);
  if (seenAsked !== asked) {
    setSeenAsked(asked);
    if (asked) setOpen(asked);
  }
  const older = useOlderOrders(slug, false);
  const link = useOrder(slug, openId);
  const [every, setEvery] = useRemembered("rowzero-orders-every");
  const [compact, setCompact] = useRemembered("rowzero-orders-compact");

  const page = pageAt("/app/orders");
  const noun = context?.words.noun ?? { one: "order", many: "orders", id: "Order" };
  const rows = older.orders;
  const open = link.order;
  const shown = context ? rows.filter((order) => matches(chosen, order.id, problemKey(order, context.safe))) : [];
  const onBox = useCallback((ids: string[] | null) => setChosen((now) => chooseDots(now, ids)), []);
  const onProblem = useCallback((problem: string) => setChosen((now) => chooseProblem(now, problem)), []);
  const loaded = new Set(rows.map((order) => order.id));
  const matching = (insights?.points ?? []).filter((point) => matches(chosen, point.decision_id, point.problem));

  return (
    <SidePanel
      open={(open !== null || link.looking) && context !== null}
      onClose={() => setOpen(null)}
      title={open && context ? orderTitle(context.words, open, context.columns, context.levers.map((lever) => lever.column)) : noun.id}
      panel={open && context ? <OrderPanel key={open.id} order={open} context={context} /> : link.looking ? <Skeleton className="h-band" /> : null}
    >
      <PageColumn>
        <PageHeader title={pageName(page, context?.words.noun.many ?? null)} question={page.question} actions={<ExplainSwitch />} />
        {/* Under the header: a link to an order says so where it is seen, on a phone too. */}
        {link.gone ? (
          <div role="status" className="flex flex-wrap items-center gap-2 text-dense text-secondary">
            <span>That {noun.one} is no longer there.</span>
            <Button onClick={() => setOpen(null)}>Clear</Button>
          </div>
        ) : null}
        {link.error ? (
          <div className="flex flex-col items-start gap-2">
            <ErrorNote error={link.error} />
            <Button variant="quiet" onClick={link.retry}>
              Try again
            </Button>
          </div>
        ) : null}
        {context ? (
          <>
            <OrderCharts
              context={context}
              insights={insights}
              error={error}
              onRetry={reload}
              chosen={chosen}
              onBox={onBox}
              onProblem={onProblem}
              onOpen={setOpen}
            />
            <Section
              title={`Latest ${noun.many}`}
              line={rows.length ? `${(insights?.points.length ?? 0) > rows.length ? `The ${rows.length} newest of ${insights!.points.length}` : "Newest first"}, live. The charts count all of them.` : undefined}
              actions={
                <div className="flex flex-wrap gap-4">
                  <Switch checked={every === "1"} onChange={(on) => setEvery(on ? "1" : "0")}>
                    Show every {noun.one}
                  </Switch>
                  <Switch checked={compact === "1"} onChange={(on) => setCompact(on ? "1" : "0")}>
                    Compact
                  </Switch>
                </div>
              }
            >
              {isChoosing(chosen) ? (
                <ChosenLine context={context} chosen={chosen} matching={matching.length} hidden={matching.filter((point) => !loaded.has(point.decision_id)).length} onClear={() => setChosen(NOTHING_CHOSEN)} />
              ) : null}
              <OrderTable
                context={context}
                orders={shown}
                total={rows.length}
                loading={rows.length === 0 && (older.loading || (!state.complete && !state.error))}
                onStart={() => void start()}
                openId={openId}
                onOpen={setOpen}
                showEvery={every === "1"}
                compact={compact === "1"}
                end={<ShowOlder older={older} />}
              />
            </Section>
          </>
        ) : (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-band" />
            <Skeleton className="h-band" />
          </div>
        )}
      </PageColumn>
    </SidePanel>
  );
}
