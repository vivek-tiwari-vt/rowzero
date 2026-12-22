"use client";

import { memo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Disclosure } from "@/components/ui/Disclosure";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Switch } from "@/components/ui/Switch";
import { useSwitchApp } from "@/hooks/useApps";
import type { ConnectedApp, Delivery, Message } from "@/lib/api/types";
import { appInfo, STATE_WORDS } from "@/lib/apps/apps";
import { formatAs } from "@/lib/format";
import { dayTime } from "@/lib/when";
import { LastSent } from "./LastSent";

const TONE = { ready: "safe", off: "muted", needs_key: "muted", failing: "critical", stand_in: "muted" } as const;

interface Props {
  slug: string;
  app: ConnectedApp;
  last: Delivery | undefined;
  would: Message | undefined;
  /** "Order 12", the order the message is written for. */
  example: string;
  /** What the person may do; nothing until it is known. */
  can: readonly string[] | undefined;
  reload: () => Promise<void>;
}

/** One app: what it may do, what it sent last, what it would send, and whether it is on. */
export const AppRow = memo(function AppRow({ slug, app, last, would, example, can, reload }: Props) {
  const [isShown, setShown] = useState(false);
  const flip = useSwitchApp(slug, reload);
  const info = appInfo(app.app);
  const maySwitch = can?.includes("connect_apps") ?? false;
  const why = app.state === "needs_key" ? (info.connect ?? app.detail) : app.state === "failing" || app.state === "stand_in" ? app.detail : null;
  const used = app.last_used_at ? `Sent ${formatAs("count", app.sent)}, failed ${formatAs("count", app.failed)}. Last used ${dayTime(app.last_used_at)}.` : null;

  return (
    <li className="flex flex-col gap-2 border-b py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="min-w-0 break-words text-base font-semibold">{info.name}</h3>
        <Chip tone={TONE[app.state]}>{STATE_WORDS[app.state]}</Chip>
        {app.can_switch ? (
          <span className="ml-auto">
            <Switch checked={app.is_on} disabled={!maySwitch || flip.pending} onChange={(on) => void flip.run(app.app, on)} label={`${info.name} on`} />
          </span>
        ) : null}
      </div>
      <p className="max-w-prose text-pretty text-dense text-secondary">{info.may}</p>
      {why ? <p className="max-w-prose text-pretty text-dense text-muted">{why}</p> : null}
      {app.can_switch && can && !maySwitch ? <p className="text-dense text-muted">Your role cannot switch apps.</p> : null}
      {flip.error ? <ErrorNote error={flip.error} /> : null}
      {used ? <p className="text-dense text-muted">{used}</p> : null}
      {last ? <LastSent delivery={last} can={can} reload={reload} /> : null}
      {would ? (
        <div>
          <Button aria-expanded={isShown} onClick={() => setShown(!isShown)} className="-ml-3">
            {isShown ? "Hide the exact text" : "Show the exact text it would get"}
          </Button>
          <Disclosure open={isShown}>
            <div className="flex max-w-prose flex-col gap-1 rounded-md bg-subtle p-3 text-dense">
              <p className="text-muted">For {example}</p>
              <p className="break-words font-medium">{would.title}</p>
              <p className="whitespace-pre-wrap break-words text-secondary">{would.body}</p>
            </div>
          </Disclosure>
        </div>
      ) : null}
    </li>
  );
});
