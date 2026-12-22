"use client";

import Link from "next/link";
import { Section } from "@/components/ui/Section";
import { useConnected } from "@/hooks/useApps";
import { useLastVisit } from "@/hooks/useLastVisit";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision, Insights } from "@/lib/api/types";
import { ownWorkLine, sendNote, startedAlone } from "@/lib/findings/home";
import { withBusiness } from "@/lib/pages";
import { OrderGrid } from "./OrderGrid";

interface Props {
  context: OrderContext;
  slug: string;
  insights: Insights | null;
  failed: boolean;
  decisions: readonly Decision[];
  onOpen: (decisionId: string) => void;
}

/** What it started without asking since the last visit: how much, and the newest few. */
export function OwnWork({ context, slug, insights, failed, decisions, onOpen }: Props) {
  const since = useLastVisit(`rowzero-home-seen-${slug}`);
  const apps = useConnected(slug).data;
  const alone = decisions.filter((order) => startedAlone(order.execution_status, order.created_at, since)).slice(0, 3);
  const note = apps && sendNote(apps);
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
      {alone.length ? <OrderGrid context={context} orders={alone} columns={3} onOpen={onOpen} /> : null}
      {note ? (
        <p className="text-dense text-secondary">
          {note}{" "}
          <Link href={withBusiness("/app/apps", slug)} className="text-accent-text hover:underline">
            Connected apps
          </Link>
        </p>
      ) : null}
    </Section>
  );
}
