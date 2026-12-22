"use client";

import { useCallback, useState } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { FlowGraph } from "@/components/charts/FlowGraph";
import { Finds } from "@/components/data/Finds";
import { SidePanel } from "@/components/shell/SidePanel";
import { useWords } from "@/components/shell/useWords";
import { Button } from "@/components/ui/Button";
import { CardRow } from "@/components/ui/CardRow";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { useApps, useWouldSend } from "@/hooks/useApps";
import { useNews } from "@/hooks/useNews";
import { appInfo, connectedFirst, FLOW_HEIGHT, GROUPS, inOrder, orderGraph, sendFinding, shownApps, STATE_WORDS } from "@/lib/apps/apps";
import { rowName } from "@/lib/labels";
import { pageAt } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { AppCard } from "./AppCard";
import { AppDetail } from "./AppDetail";
import { OrderBook } from "./OrderBook";

/** Connected apps. Keyed by business, so nothing carries over. */
export function AppsScreen() {
  const { activeSlug } = useWorkspace();
  return <Apps key={activeSlug} slug={activeSlug} />;
}

function Apps({ slug }: { slug: string }) {
  const { state } = useStream();
  const { data: me } = useAccount();
  const words = useWords();
  const { apps, deliveries, book } = useApps(slug, state.latest);

  // One real order to write the messages for; it is kept while it is listed, so the text does not change under a reader.
  const [sample, setSample] = useState<string>();
  const held = state.decisions.find((order) => order.id === sample);
  const next = held ?? state.decisions.find((order) => order.recommended_action || order.executed_action);
  if (next?.id !== sample) setSample(next?.id);
  const would = useWouldSend(next?.id);
  const [reloadApps, reloadDeliveries, reloadBook, reloadWould] = [apps.reload, deliveries.reload, book.reload, would.reload];
  const reload = useCallback(async () => {
    await Promise.all([reloadApps(), reloadDeliveries(), reloadBook(), reloadWould()]);
  }, [reloadApps, reloadDeliveries, reloadBook, reloadWould]);

  const [opened, setOpened] = useState<string | null>(null);
  const [isUnfolded, setUnfolded] = useState(false);
  const found = state.activity.find((line) => line.kind === "page_found" || line.kind === "suggestion_refused")?.id ?? "";
  const { news, answer } = useNews(slug, found);
  const maySwitch = me?.can.includes("connect_apps") ?? false;
  const example = next ? rowName(words, next.external_row_id) : "";
  // Newest first, as the API lists them.
  const lastTo = (app: string) => deliveries.data?.find((delivery) => delivery.app === app);
  const wouldTo = (app: string) => would.data?.find((message) => message.app === app);
  // What the group of switches needs said once.
  const switching = [
    "Outside apps are off until someone switches them on.",
    me?.kind === "guest" ? "A guest on the demo may, and everything goes back after an hour without use." : "",
    me && !maySwitch ? "Your role cannot switch apps." : "",
  ];

  const page = pageAt("/app/apps");
  const list = apps.data ?? [];
  // Taken from the first answer and kept until the page is left.
  const [order, setOrder] = useState<string[]>();
  if (!order && apps.data) setOrder(connectedFirst(apps.data).map((app) => app.app));
  const cards = shownApps(inOrder(list, order ?? []), isUnfolded);
  const isFoldable = list.length > cards.length || isUnfolded;
  const running = state.stream?.running ?? false;
  const newest = state.decisions[0]?.execution_status;
  const graph = orderGraph(list, running, newest === "auto_executed" || newest === "approved", words.noun.many);
  const chosen = list.find((app) => app.app === opened);
  const isStandIn = list.some((app) => app.state === "stand_in");
  const areCardsIn = apps.data !== null && !(news.loading && !news.data);

  return (
    <SidePanel
      open={chosen !== undefined}
      onClose={() => setOpened(null)}
      title={chosen ? appInfo(chosen.app).name : ""}
      panel={chosen ? <AppDetail key={chosen.app} app={chosen} last={lastTo(chosen.app)} would={wouldTo(chosen.app)} example={example} can={me?.can} reload={reload} /> : null}
    >
      <PageColumn>
        <PageHeader title={page.name} question={page.question} />
        {apps.error && !apps.data ? <LoadError error={apps.error} onRetry={apps.reload} /> : null}
        <Section title={`Where ${words.noun.many} go`} line="Each is judged by the model, and a started fix is sent on to the apps.">
          {apps.error && !apps.data ? null : (
            <ChartCard
              height={FLOW_HEIGHT}
              waiting={apps.data ? null : { kind: "rows", rows: 5 }}
              words={{
                finding: apps.data ? sendFinding(list) : "",
                shows: isStandIn ? "A simple stand-in is running, not the NVIDIA model." : `From a new ${words.noun.one} to the apps a fix can reach.`,
                howToRead: `Each box is one part, with its state under its name. Dots travel to the model while ${words.noun.many} arrive, and on to a connected app only when the newest one started a fix.`,
                source: "The state of each app as it is now.",
                table: { head: ["Part", "State"], rows: list.map((app) => [appInfo(app.app).name, STATE_WORDS[app.state]]) },
              }}
            >
              {() => <FlowGraph nodes={graph.nodes} edges={graph.edges} isTight />}
            </ChartCard>
          )}
        </Section>
        {deliveries.error && !deliveries.data ? <LoadError error={deliveries.error} onRetry={deliveries.reload} /> : null}
        {would.error ? <LoadError error={would.error} onRetry={would.reload} /> : null}
        <Finds news={news} answer={answer} slug={slug} words={words} can={me?.can} />
        {areCardsIn ? (
          GROUPS.map(({ group, title, line }) => {
            const mine = cards.filter((app) => app.group === group);
            return mine.length ? (
              <Section key={group} title={title} line={mine.some((app) => app.can_switch) ? [line, ...switching].filter(Boolean).join(" ") : line}>
                <CardRow columns="2-3">
                  {mine.map((app) => (
                    <AppCard key={app.app} slug={slug} app={app} last={lastTo(app.app)} hasText={wouldTo(app.app) !== undefined} maySwitch={maySwitch} onOpen={setOpened} reload={reload} />
                  ))}
                </CardRow>
              </Section>
            ) : null;
          })
        ) : apps.error ? null : (
          <Skeleton className="h-band" />
        )}
        {isFoldable && apps.data ? (
          <Button className="-ml-3 self-start" aria-expanded={isUnfolded} onClick={() => setUnfolded(!isUnfolded)}>
            {isUnfolded ? "Show fewer" : `Show all ${list.length}`}
          </Button>
        ) : null}
        {/* Below the app cards, so the flow and the first of them are read together; it waits for them, or they would push it down. */}
        {areCardsIn || apps.error ? <OrderBook orders={book.data} error={book.error} words={words} onRetry={book.reload} /> : null}
      </PageColumn>
    </SidePanel>
  );
}
