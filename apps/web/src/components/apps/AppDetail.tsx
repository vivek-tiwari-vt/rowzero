"use client";

import type { ConnectedApp, Delivery, Message } from "@/lib/api/types";
import { appInfo, offersConnect } from "@/lib/apps/apps";
import { formatAs } from "@/lib/format";
import { LastSent } from "./LastSent";

interface Props {
  app: ConnectedApp;
  last: Delivery | undefined;
  would: Message | undefined;
  /** "Order 12", the order the message is written for. */
  example: string;
  can: readonly string[] | undefined;
  reload: () => Promise<void>;
}

/** What the side panel says of one app: how to connect it, the exact text it would get, what it got last. */
export function AppDetail({ app, last, would, example, can, reload }: Props) {
  const info = appInfo(app.app);
  return (
    <div className="flex flex-col gap-4">
      {offersConnect(app) ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-base font-semibold">How to connect</h3>
          <p className="text-pretty text-dense text-secondary">{info.connect}</p>
        </div>
      ) : null}
      {would ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-base font-semibold">Exact text it would get</h3>
          <p className="text-dense text-muted">For {example}</p>
          {would.why ? <p className="break-words text-dense text-primary">{would.why}</p> : null}
          <div className="flex flex-col gap-1 rounded-md bg-subtle p-3 text-dense">
            <p className="break-words font-medium">{would.title}</p>
            <p className="whitespace-pre-wrap break-words text-secondary">{would.body}</p>
          </div>
        </div>
      ) : null}
      {last ? <LastSent delivery={last} can={can} reload={reload} /> : null}
      {app.last_used_at ? (
        <p className="text-dense text-muted">
          Sent {formatAs("count", app.sent)}, failed {formatAs("count", app.failed)}.
        </p>
      ) : null}
    </div>
  );
}
