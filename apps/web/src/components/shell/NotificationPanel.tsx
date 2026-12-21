"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useShowRow } from "@/hooks/useShowRow";
import { FILTERS, clock, filterItems, type NotificationFilter } from "@/lib/notifications";
import { useNotifications } from "@/state/notifications";
import { NotificationIcon } from "./NotificationIcon";

/** The list behind the bell: newest first, filtered by kind, each item with its time and at most one action. */
export function NotificationPanel({ onClose }: { onClose: () => void }) {
  const { items, unread, markRead } = useNotifications();
  const showRow = useShowRow();
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const shown = filterItems(items, filter);

  return (
    <div role="dialog" aria-label="Notifications" className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-toolbar shrink-0 items-center justify-between gap-2 border-b pl-3 pr-1">
        <h2 className="text-base font-semibold text-primary">Notifications</h2>
        <Button variant="ghost" disabled={unread === 0} onClick={() => markRead("all")}>
          Mark all read
        </Button>
      </header>
      <div className="shrink-0 px-3 py-2">
        <SegmentedControl
          label="Filter notifications"
          options={FILTERS}
          value={filter}
          onChange={(next) => {
            setFilter(next);
            markRead(next);
          }}
        />
      </div>
      {shown.length === 0 ? (
        <div className="px-3 pb-4 pt-2">
          <EmptyState message="Nothing here yet. Rows that need review, your own actions and system states appear as they happen." />
        </div>
      ) : (
        <ul className="min-h-0 flex-1 overflow-auto">
          {shown.map((item) => (
            <li key={item.id} className="flex gap-3 border-t px-3 py-3">
              <NotificationIcon tone={item.tone} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="min-w-0 truncate text-base font-medium text-primary">{item.title}</p>
                  <time className="num shrink-0 text-micro text-muted">{clock(item.at)}</time>
                </div>
                <p className="truncate text-dense text-secondary" title={item.detail}>
                  {item.detail}
                </p>
                {item.action ? (
                  <div>
                    <Button
                      variant="ghost"
                      className="-ml-3 text-accent-text"
                      onClick={() => {
                        if (item.action) showRow(item.action);
                        onClose();
                      }}
                    >
                      {item.action.label}
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
