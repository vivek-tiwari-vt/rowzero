"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { useHomeWaiting } from "@/hooks/useHomeWaiting";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision, StreamState } from "@/lib/api/types";
import { needsYou, waitingNow } from "@/lib/findings/home";
import { formatAs } from "@/lib/format";
import { withBusiness } from "@/lib/pages";
import { refusal } from "@/lib/roles";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { OrderGrid } from "./OrderGrid";
import { OrderNote } from "./OrderNote";

interface Props {
  context: OrderContext;
  slug: string;
  /** The server's count of what waits; undefined until the businesses are loaded. */
  count: number | undefined;
  stream: StreamState | null;
}

/** The three that wait with the most at stake, and the one way to decide them. */
export function NeedsYou({ context, slug, count, stream }: Props) {
  const router = useRouter();
  const { state, start, control } = useStream();
  const { decisions, complete, connection } = state;
  const { data: me } = useAccount();
  const { noun } = context.words;
  const answer = useHomeWaiting(slug, `${count ?? ""} ${connection}`);
  const waiting = waitingNow(answer.data, decisions, complete);
  const shows = needsYou({ loaded: decisions.length, complete, waiting, failed: answer.error !== null, stream });
  const total = waiting?.total ?? 0;
  const top = waiting?.orders.slice(0, 3) ?? [];
  const open = useCallback((id: string) => router.push(withBusiness(`/app/inbox?order=${encodeURIComponent(id)}`, slug)), [router, slug]);
  const tally = (status: Decision["execution_status"]) => formatAs("count", decisions.filter((order) => order.execution_status === status).length);
  const alone = decisions.filter((order) => order.execution_status === "auto_executed").length;
  const none = `No ${noun.many} yet. What needs you shows here once they come in.`;
  const refused = refusal(me, "change_rules");

  return (
    <Section
      title={total ? `${formatAs("count", total)} ${total === 1 ? `${noun.one} needs` : `${noun.many} need`} your OK` : "Needs your OK"}
      // Only the newest 100 were looked at, so the claim says so.
      line={shows === "review" && waiting && !waiting.isAll ? `With the most at stake among the newest 100 that wait.` : undefined}
      actions={
        // As tall with no button as with one, so nothing below moves when the answer comes.
        <span className="flex min-h-control items-center">
          {shows === "review" ? (
            <Button variant="primary" onClick={() => open(top[0].id)}>
              Review the first
            </Button>
          ) : null}
        </span>
      }
    >
      {shows === "review" ? (
        <OrderGrid context={context} orders={top} columns={3} onOpen={open} />
      ) : shows === "loading" ? (
        <OrderGrid orders={null} count={3} columns={3} />
      ) : shows === "unknown" && answer.error ? (
        <LoadError error={answer.error} onRetry={answer.reload} />
      ) : (
        <OrderNote>
          {shows === "clear" ? (
            <EmptyState
              message={`Nothing waits for you. Among the ${formatAs("count", decisions.length)} newest ${noun.many}: ${formatAs("count", alone)} ${alone === 1 ? "fix" : "fixes"} started alone, ${tally("approved")} approved by you or your team, ${tally("declined")} declined.`}
            />
          ) : shows === "coming" ? (
            <EmptyState message={`The first ${noun.many} are on their way.`} />
          ) : shows === "start" ? (
            <EmptyState
              message={none}
              action={
                <div className="flex flex-col items-start gap-2">
                  <Button variant="primary" pending={control.pending} disabled={refused !== null} onClick={() => void start()}>
                    Start the demo
                  </Button>
                  {refused ? <p className="text-dense text-secondary">{refused}</p> : null}
                  {control.error && !refused ? <ErrorNote error={control.error} /> : null}
                </div>
              }
            />
          ) : (
            <EmptyState
              message={none}
              action={
                <Link href={withBusiness("/app/add", slug)} className="lone-link">
                  Add your data
                </Link>
              }
            />
          )}
        </OrderNote>
      )}
    </Section>
  );
}
