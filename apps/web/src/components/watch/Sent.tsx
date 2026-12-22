"use client";

import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useSent } from "@/hooks/useWatch";
import type { Decision } from "@/lib/api/types";
import { appInfo, DELIVERY_WORDS } from "@/lib/apps/apps";

/** After a yes: where each message really got to. */
export function Sent({ order }: { order: Decision }) {
  const sent = useSent(order);
  if (sent.error) return <ErrorNote error={sent.error} />;
  if (!sent.data) return <Skeleton className="h-toolbar" />;
  if (!sent.data.length) return <p className="text-base">No message is listed for this order.</p>;
  return (
    <ul className="max-w-prose">
      {sent.data.map((delivery) => (
        <li key={delivery.id} className="flex justify-between gap-2 border-t py-2 text-dense">
          <span className="min-w-0 break-words font-medium">{appInfo(delivery.app).name}</span>
          <span className="shrink-0 text-secondary">{DELIVERY_WORDS[delivery.status]}</span>
        </li>
      ))}
    </ul>
  );
}
