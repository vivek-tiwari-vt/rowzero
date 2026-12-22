"use client";

import Link from "next/link";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { useConnected } from "@/hooks/useApps";
import { useLastVisit } from "@/hooks/useLastVisit";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useStartedAlone } from "@/hooks/useStartedAlone";
import type { Decision, Insights, Policy } from "@/lib/api/types";
import { ownWorkLine, sendNote, startedAlone, whyNotAlone } from "@/lib/findings/home";
import { withBusiness } from "@/lib/pages";
import { OrderGrid } from "./OrderGrid";
import { OrderNote } from "./OrderNote";
import { StartedAlone } from "./StartedAlone";

interface Props {
  context: OrderContext;
  slug: string;
  insights: Insights | null;
  failed: boolean;
  decisions: readonly Decision[];
  /** What it may do alone; null until the business is known. */
  policy: Policy | null;
  stopped: boolean;
  /** Changes when something happened, so what the apps answered is asked again. */
  signal: string;
  /** The id of the last line of the record, of any kind. */
  latest: string;
  onOpen: (decisionId: string) => void;
}

/** What it started without asking since the last visit: how much, and the newest three; else why nothing. */
export function OwnWork({ context, slug, insights, failed, decisions, policy, stopped, signal, latest, onOpen }: Props) {
  const since = useLastVisit(`rowzero-home-seen-${slug}`);
  const apps = useConnected(slug).data;
  const ids = (insights?.points ?? [])
    .filter((point) => startedAlone(point.status, point.created_at, since))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 3)
    .map((point) => point.decision_id);
  const work = useStartedAlone(slug, ids, decisions, signal, latest);
  const note = apps && sendNote(apps);
  const shown = ids.length ? work.data : null;
  return (
    <Section
      title="Done on its own"
      line={insights ? ownWorkLine(insights.points, since) : failed ? "How much it started on its own could not be loaded." : "\u00a0"}
      actions={
        <Link href={withBusiness("/app/record", slug)} className="lone-link">
          Every step
        </Link>
      }
    >
      {/* The last answer stays while the next is on its way; Home is keyed by business, so it is this one's. */}
      {shown ? (
        <ul className="grid grid-cols-1 gap-x-6 lg:grid-cols-2 xl:grid-cols-3">
          {shown.orders.map((order) => (
            <StartedAlone key={order.id} context={context} order={order} deliveries={shown.deliveries} onOpen={onOpen} />
          ))}
        </ul>
      ) : ids.length && work.error ? (
        <LoadError error={work.error} onRetry={work.reload} />
      ) : ids.length || (!insights && !failed) ? (
        <OrderGrid orders={null} count={ids.length || 3} columns={3} />
      ) : insights && policy ? (
        <OrderNote>
          <p className="text-base text-secondary">{whyNotAlone(policy, stopped, { since, points: insights.points, orders: decisions, noun: context.words.noun })}</p>
          <Link href={withBusiness("/app/automations", slug)} className="lone-link">
            Change what it may do alone
          </Link>
        </OrderNote>
      ) : null}
      {/* Holds its line before the apps are known, so what follows does not move. */}
      <p className="min-h-6 text-dense text-secondary">
        {note ? (
          <>
            {note}{" "}
            <Link href={withBusiness("/app/apps", slug)} className="text-accent-text hover:underline">
              Connected apps
            </Link>
          </>
        ) : null}
      </p>
    </Section>
  );
}
