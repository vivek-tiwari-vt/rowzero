"use client";

import { useCallback, useState } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { FlowGraph } from "@/components/charts/FlowGraph";
import { useWords } from "@/components/shell/useWords";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { useApps, useWouldSend } from "@/hooks/useApps";
import { appInfo, GROUPS, orderGraph, sendFinding, STATE_WORDS } from "@/lib/apps/apps";
import { rowName } from "@/lib/labels";
import { pageAt } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { AppRow } from "./AppRow";
import { OrderBook } from "./OrderBook";

/** The flow with its five apps one under another, so the card waits at the height it will have. */
const FLOW_HEIGHT = 464;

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

  const page = pageAt("/app/apps");
  const list = apps.data ?? [];
  const running = state.stream?.running ?? false;
  const newest = state.decisions[0]?.execution_status;
  const graph = orderGraph(list, running, newest === "auto_executed" || newest === "approved", words.noun.many);

  return (
    <PageColumn>
      <PageHeader title={page.name} question={page.question} actions={<ExplainSwitch />} />
      {apps.error && !apps.data ? <LoadError error={apps.error} onRetry={apps.reload} /> : null}
      <Section title={`Where ${words.noun.many} go`} line="Each is judged by the model, and a started fix is sent on to the apps.">
        {apps.error && !apps.data ? null : (
          <ChartCard
            height={FLOW_HEIGHT}
            waiting={apps.data ? null : { kind: "rows", rows: 5 }}
            words={{
              finding: apps.data ? sendFinding(list) : "",
              shows: `From a new ${words.noun.one} to the apps a fix can reach.`,
              howToRead: `Each box is one part, with its state under its name. Dots travel to the model while ${words.noun.many} arrive, and on to a connected app only when the newest one started a fix.`,
              source: "The state of each app as it is now.",
              table: { head: ["Part", "State"], rows: list.map((app) => [appInfo(app.app).name, STATE_WORDS[app.state]]) },
            }}
          >
            {() => <FlowGraph nodes={graph.nodes} edges={graph.edges} />}
          </ChartCard>
        )}
        <OrderBook orders={book.data} error={book.error} words={words} onRetry={book.reload} />
      </Section>
      {deliveries.error && !deliveries.data ? <LoadError error={deliveries.error} onRetry={deliveries.reload} /> : null}
      {would.error ? <LoadError error={would.error} onRetry={would.reload} /> : null}
      {apps.data ? (
        GROUPS.map(({ group, title, line }) => {
          const mine = list.filter((app) => app.group === group);
          return mine.length ? (
            <Section key={group} title={title} line={line}>
              <ul className="flex flex-col">
                {mine.map((app) => (
                  <AppRow
                    key={app.app}
                    slug={slug}
                    app={app}
                    // Newest first, as the API lists them.
                    last={deliveries.data?.find((delivery) => delivery.app === app.app)}
                    would={would.data?.find((message) => message.app === app.app)}
                    example={next ? rowName(words, next.external_row_id) : ""}
                    can={me?.can}
                    reload={reload}
                  />
                ))}
              </ul>
            </Section>
          ) : null;
        })
      ) : apps.error ? null : (
        <Skeleton className="h-band" />
      )}
    </PageColumn>
  );
}
