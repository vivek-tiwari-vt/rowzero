"use client";

import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useRetry } from "@/hooks/useApps";
import type { Delivery } from "@/lib/api/types";
import { canRetry, DELIVERY_WORDS } from "@/lib/apps/apps";
import { dayTime } from "@/lib/when";

/** The newest message to an app, what became of it, and a second try where one is safe to offer. */
export function LastSent({ delivery, can, reload }: { delivery: Delivery; can: readonly string[] | undefined; reload: () => Promise<void> }) {
  const retry = useRetry(reload);
  const maySend = can?.includes("approve") ?? false;
  return (
    <div className="flex max-w-prose flex-col items-start gap-1 text-dense">
      <p className={delivery.status === "failed" ? "text-critical" : "text-primary"}>
        Last message, {dayTime(delivery.updated_at)}: {DELIVERY_WORDS[delivery.status]}
      </p>
      <p className="break-words text-secondary">{delivery.title}</p>
      <p className="whitespace-pre-wrap break-words text-muted">{delivery.body}</p>
      {canRetry(delivery.status) ? (
        <>
          <Button variant="quiet" disabled={!maySend} pending={retry.pending} onClick={() => void retry.run(delivery.id)}>
            Send again
          </Button>
          {delivery.status === "unsure" ? <p className="text-muted">Sending again may make it arrive twice.</p> : null}
          {can && !maySend ? <p className="text-muted">Your role cannot send again.</p> : null}
        </>
      ) : null}
      {retry.error ? <ErrorNote error={retry.error} /> : null}
    </div>
  );
}
