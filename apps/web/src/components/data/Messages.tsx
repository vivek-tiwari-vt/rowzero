"use client";

import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMessages } from "@/hooks/useOrderDetails";
import { capital, spaced } from "@/lib/labels/text";
import { APP_STATE } from "@/lib/orders/waiting";

/** The exact text each app would get, before anything is sent. */
export function Messages({ decisionId }: { decisionId: string }) {
  const messages = useMessages(decisionId);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-base font-semibold">The exact messages</h3>
      {messages.error ? <ErrorNote error={messages.error} /> : null}
      {!messages.data && !messages.error ? <Skeleton className="h-toolbar" /> : null}
      {messages.data?.length === 0 ? <p className="text-dense text-muted">No app gets a message.</p> : null}
      {messages.data?.map((message) => (
        <div key={message.app} className="flex flex-col gap-1 border-b pb-2 last:border-b-0">
          <p className="flex justify-between gap-2 text-dense">
            <span className="font-medium">{capital(spaced(message.app))}</span>
            <span className={message.state === "ready" ? "text-primary" : "text-muted"}>{APP_STATE[message.state]}</span>
          </p>
          <p className="break-words text-dense text-secondary">{message.title}</p>
          <p className="whitespace-pre-wrap break-words text-dense text-muted">{message.body}</p>
        </div>
      ))}
    </div>
  );
}
