"use client";

import { Bell } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useGuideMark } from "@/hooks/useGuideMark";
import { Popover } from "@/components/ui/Popover";
import { useNotifications } from "@/state/notifications";
import { NotificationPanel } from "./NotificationPanel";

/** The bell with its unread count, and the panel that opens from it. */
export function NotificationBell({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const { unread } = useNotifications();
  const mark = useGuideMark<HTMLButtonElement>("bell");
  return (
    <Popover
      open={open}
      onClose={onClose}
      align="right"
      rootClassName="static md:relative"
      className="flex max-h-notify w-notify flex-col p-0"
      trigger={
        <Button
          variant="ghost"
          icon={Bell}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          className="relative"
          {...mark}
          onClick={onToggle}
        >
          {unread > 0 ? (
            <span aria-hidden className="num absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-micro font-semibold text-accent-contrast">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      }
    >
      <NotificationPanel onClose={onClose} />
    </Popover>
  );
}
