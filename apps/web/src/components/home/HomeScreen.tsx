"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { LoadError } from "@/components/ui/LoadError";
import { CardRow } from "@/components/ui/CardRow";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { useAutoStart } from "@/hooks/useAutoStart";
import { useInsights } from "@/hooks/useInsights";
import { useOrderContext } from "@/hooks/useOrderContext";
import { arrivals } from "@/lib/arrivals";
import { pageAt, withBusiness } from "@/lib/pages";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { AtStakeLive } from "./AtStakeLive";
import { BusyTimes } from "./BusyTimes";
import { Figures } from "./Figures";
import { HomeOutline } from "./HomeOutline";
import { LatestOrders } from "./LatestOrders";
import { MoneyByProblem } from "./MoneyByProblem";
import { NeedsYou } from "./NeedsYou";
import { OwnWork } from "./OwnWork";

/** Home: what needs you, then what happened. Keyed by business, so nothing carries over. */
export function HomeScreen() {
  const { activeSlug } = useWorkspace();
  return <Home key={activeSlug} slug={activeSlug} />;
}

function Home({ slug }: { slug: string }) {
  const { state, start } = useStream();
  const { decisions, complete } = state;
  const { workspaces, detail, error: unopened } = useWorkspace();
  const business = workspaces.find((one) => one.slug === slug);
  const waiting = business?.waiting;
  const stopped = business?.is_stopped ?? false;
  // A reset empties the newest id and an answer changes the count, so both ask for the figures again.
  const { insights, error, reload } = useInsights(slug, `${decisions[0]?.id ?? "none"} ${waiting ?? ""}`);
  // An empty, complete list means every stored order is gone, whatever the last answer still says.
  const figures = useMemo(() => (insights && complete && !decisions.length ? { ...insights, points: [], flow: [] } : insights), [insights, complete, decisions]);
  const orders = useMemo(() => arrivals(figures?.points ?? null, { complete, decisions }), [figures, complete, decisions]);
  const context = useOrderContext(insights);
  // The detail's stream, not the live one: that one can still be the business just left.
  useAutoStart(slug, detail?.stream, start);
  const router = useRouter();
  const openOrders = useCallback(() => router.push(withBusiness("/app/orders", slug)), [router, slug]);
  const openOrder = useCallback((id: string) => router.push(withBusiness(`/app/orders?order=${encodeURIComponent(id)}`, slug)), [router, slug]);
  const stream = state.stream ?? detail?.stream ?? null;
  const page = pageAt("/app");
  const failed = !insights && error !== null;

  return (
    <PageColumn>
      <PageHeader title={page.name} question={page.question} actions={<ExplainSwitch />} />
      {context ? (
        <>
          <NeedsYou context={context} slug={slug} count={waiting} stream={stream} />
          <Section title="What happened" line={business?.is_sample ? `Sample ${context.words.noun.many} laid over the last seven days: when they came, and the money at stake.` : `The money at stake, and when the ${context.words.noun.many} came in.`}>
            {failed ? <LoadError error={error} onRetry={reload} /> : null}
            <Figures insights={figures} orders={orders} failed={failed} noun={context.words.noun} slug={slug} />
            <CardRow>
              <AtStakeLive orders={orders} failed={failed} words={context.words} onOpen={openOrder} />
              <MoneyByProblem context={context} insights={figures} failed={failed} onOpen={openOrders} />
            </CardRow>
            <BusyTimes context={context} insights={figures} failed={failed} onOpen={openOrder} />
          </Section>
          <OwnWork context={context} slug={slug} insights={figures} failed={failed} decisions={decisions} policy={detail?.policy ?? null} stopped={stopped} signal={state.activity[0]?.id ?? ""} latest={state.latest} onOpen={openOrder} />
          <LatestOrders context={context} slug={slug} decisions={decisions} complete={complete} onOpen={openOrder} />
        </>
      ) : (
        <HomeOutline slug={slug} message={unopened ? "Nothing can be shown until this business can be opened." : null} />
      )}
    </PageColumn>
  );
}
