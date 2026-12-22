"use client";

import { useCallback, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { Button } from "@/components/ui/Button";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { SidePanel } from "@/components/shell/SidePanel";
import { useInsights } from "@/hooks/useInsights";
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
  const [openId, setOpen] = useState<string | null>(null);
  const [every, setEvery] = useRemembered("rowzero-orders-every");
  const [compact, setCompact] = useRemembered("rowzero-orders-compact");

  const page = pageAt("/app/orders");
  const noun = context?.words.noun ?? { one: "order", many: "orders", id: "Order" };
  const open = state.decisions.find((order) => order.id === openId) ?? null;
  const shown = context ? state.decisions.filter((order) => matches(chosen, order.id, problemKey(order, context.safe))) : [];
  const onBox = useCallback((ids: string[] | null) => setChosen((now) => chooseDots(now, ids)), []);
  const onProblem = useCallback((problem: string) => setChosen((now) => chooseProblem(now, problem)), []);
  // A dot can stand for an order older than the loaded list.
  const tooOld = openId !== null && !open && state.decisions.length > 0;
  const loaded = new Set(state.decisions.map((order) => order.id));
  const matching = (insights?.points ?? []).filter((point) => matches(chosen, point.decision_id, point.problem));

  return (
    <SidePanel
      open={open !== null && context !== null}
      onClose={() => setOpen(null)}
      title={open && context ? orderTitle(context.words, open, context.columns, context.levers.map((lever) => lever.column)) : ""}
      panel={open && context ? <OrderPanel key={open.id} order={open} context={context} /> : null}
    >
      <PageColumn>
        <PageHeader title={pageName(page, context?.words.noun.many ?? null)} question={page.question} actions={<ExplainSwitch />} />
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
              line={state.decisions.length ? `The ${state.decisions.length} newest, live. The charts count all of them.` : undefined}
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
              {tooOld ? (
                <div role="status" className="flex flex-wrap items-center gap-2 text-dense text-secondary">
                  <span>That {noun.one} is older than this list, so it cannot be opened here.</span>
                  <Button onClick={() => setOpen(null)}>Clear</Button>
                </div>
              ) : null}
              <OrderTable
                context={context}
                orders={shown}
                total={state.decisions.length}
                loading={!state.complete && state.decisions.length === 0 && !state.error}
                onStart={() => void start()}
                openId={openId}
                onOpen={setOpen}
                showEvery={every === "1"}
                compact={compact === "1"}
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
