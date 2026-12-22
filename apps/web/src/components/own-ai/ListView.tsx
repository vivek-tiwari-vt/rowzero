"use client";

import { useRouter } from "next/navigation";
import { ChartCard } from "@/components/charts/ChartCard";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { CardRow } from "@/components/ui/CardRow";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { useOwnList, type Loaded } from "@/hooks/useOwnAi";
import type { Me } from "@/lib/api/types";
import { pageAt, withBusiness } from "@/lib/pages";
import { refusal } from "@/lib/roles";
import { useHealth } from "@/state/health";
import { AiRow } from "./AiRow";
import { DailyLimits } from "./DailyLimits";
import { HowItGoes } from "./HowItGoes";
import { Results } from "./Results";
import { SpendingStrip } from "./SpendingStrip";
import { Stale } from "./Stale";
import { StartForm } from "./StartForm";

const PAGE = pageAt("/app/own-ai");
const COMING = { finding: "", howToRead: "", source: "", table: { head: [], rows: [] } };

export function ListView({ slug, me }: { slug: string; me: Me | null }) {
  const router = useRouter();
  const { health } = useHealth();
  const hasKey = health?.nebius_token_factory.connected ?? null;
  const { all, error, reload, create, paid } = useOwnList(slug);
  const href = (id: string) => withBusiness(`/app/own-ai?ai=${id}`, slug);
  const rows = (list: Loaded[]) => (
    <ul className="flex flex-col">
      {list.map((one) => (
        <AiRow key={one.own.id} {...one} href={href(one.own.id)} hasKey={hasKey} />
      ))}
    </ul>
  );
  const ready = all?.filter((one) => one.own.is_ready_made) ?? [];
  const mine = all?.filter((one) => !one.own.is_ready_made) ?? [];
  return (
    <PageColumn>
      <PageHeader title={PAGE.name} question={PAGE.question} />
      <HowItGoes />
      <SpendingStrip me={me} paid={paid} />
      {error ? all ? <Stale error={error} /> : <LoadError error={error} onRetry={reload} /> : null}
      {!all && !error ? (
        <Section title="How they did" line="Each AI's exam, and what it learns from.">
          <CardRow columns={2}>
            {["The score on a sealed exam, with the range it could have.", "How many examples each AI has, and where they came from."].map((shows) => (
              <ChartCard key={shows} words={{ ...COMING, shows }} waiting={{ kind: "rows" }}>
                {() => null}
              </ChartCard>
            ))}
          </CardRow>
        </Section>
      ) : null}
      {all ? (
        <>
          <Results all={all} />
          {ready.length ? (
            <Section title="Ready-made" line="Finished ones to look at, try and copy.">
              {rows(ready)}
            </Section>
          ) : null}
          <Section title="Yours" line={mine.length ? "The ones you made or copied." : "You have none yet. Start one below, or copy a ready-made one."}>
            {mine.length ? rows(mine) : null}
          </Section>
          {/* Only now: above it, a list that arrives later would push it down while someone types. */}
          <StartForm
            pending={create.pending}
            why={refusal(me, "add_data")}
            error={create.error?.detail ?? null}
            onCreate={(body) => void create.run(body).then((own) => own && router.push(href(own.id)))}
          />
        </>
      ) : null}
      {/* Last on the page, so it too waits for the list. */}
      {(all || error) && (paid.spending || !paid.failed) ? (
        <Section title="What it may cost a day">
          <DailyLimits spending={paid.spending} />
        </Section>
      ) : null}
    </PageColumn>
  );
}
