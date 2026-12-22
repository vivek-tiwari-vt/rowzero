"use client";

import { Activity, BookOpen, Boxes, Calendar, Cpu, HardDrive, ListTodo, MessageSquare, PenLine, Plug, Scale, Search, Server, Table2, type LucideIcon } from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Icon } from "@/components/ui/Icon";
import { Switch } from "@/components/ui/Switch";
import { useSwitchApp } from "@/hooks/useApps";
import type { ConnectedApp, Delivery } from "@/lib/api/types";
import { appInfo, cardDetail, DELIVERY_WORDS, panelLabel, STATE_WORDS } from "@/lib/apps/apps";
import { dayTime } from "@/lib/when";

const TONE = { ready: "safe", off: "muted", needs_key: "muted", failing: "critical", stand_in: "muted" } as const;

const ICONS: Record<string, LucideIcon> = {
  practice_orders: BookOpen,
  order_sheet: Table2,
  todo_list: ListTodo,
  calendar: Calendar,
  chat: MessageSquare,
  nvidia_tabular: Cpu,
  token_factory: PenLine,
  decision_model: Scale,
  object_store: HardDrive,
  tracing_export: Activity,
  web_research: Search,
  hugging_face: Boxes,
  nebius_gpu: Server,
};

interface Props {
  slug: string;
  app: ConnectedApp;
  last: Delivery | undefined;
  /** Whether there is a message to read for this app. */
  hasText: boolean;
  maySwitch: boolean;
  onOpen: (app: string) => void;
  reload: () => Promise<void>;
}

/** One app: what it does, whether it is on, what it did last. The rest is in the side panel. */
export const AppCard = memo(function AppCard({ slug, app, last, hasText, maySwitch, onOpen, reload }: Props) {
  const flip = useSwitchApp(slug, reload);
  const info = appInfo(app.app);
  const did = last
    ? `Last message ${dayTime(last.updated_at)}: ${DELIVERY_WORDS[last.status]}`
    : app.last_used_at
      ? `Last used ${dayTime(app.last_used_at)}`
      : app.can_switch && app.state !== "needs_key"
        ? "Nothing sent yet"
        : null;
  const detail = cardDetail(app);
  const open = panelLabel(app, last !== undefined, hasText);

  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="flex h-pill items-center text-muted">
          <Icon as={ICONS[app.app] ?? Plug} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col items-start">
          <h3 className="break-words text-base font-semibold">{info.name}</h3>
          <Chip tone={TONE[app.state]} className={TONE[app.state] === "muted" ? "px-0" : undefined}>
            {STATE_WORDS[app.state]}
          </Chip>
        </div>
        {app.can_switch ? <Switch checked={app.is_on} disabled={!maySwitch} onChange={(on) => !flip.pending && void flip.run(app.app, on)} label={`${info.name} on`} /> : null}
      </div>
      <div className="flex flex-col gap-1 text-dense">
        <p className="text-pretty text-secondary">{info.may}</p>
        {detail ? <p className="text-pretty break-words text-muted">{detail}</p> : null}
        {did ? <p className={last?.status === "failed" ? "text-critical" : "text-muted"}>{did}</p> : null}
        {last?.status === "not_sent" && last.last_error ? <p className="break-words text-secondary">{last.last_error}</p> : null}
      </div>
      {flip.error ? <ErrorNote error={flip.error} /> : null}
      {open ? (
        <div className="-ml-3 mt-auto">
          <Button aria-label={`${open}: ${info.name}`} onClick={() => onOpen(app.app)}>
            {open}
          </Button>
        </div>
      ) : null}
    </Card>
  );
});
