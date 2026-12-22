"use client";

import { Bell as BellIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Popover } from "@/components/ui/Popover";
import { useReturnFocus } from "@/hooks/useReturnFocus";
import { withBusiness } from "@/lib/pages";
import { useFeed } from "@/state/feed";
import { useWorkspace } from "@/state/workspace";
import { NoticeList } from "./NoticeList";

/** The bell, its unread count, and the panel that opens from it. */
export function Bell() {
  const { unread, latest, markSeen, reload } = useFeed();
  const { activeSlug } = useWorkspace();
  const [open, setOpen] = useState(false);
  /** How many were news when the list was opened; opening reads them. */
  const [news, setNews] = useState(0);
  const panel = useReturnFocus<HTMLDivElement>(open);
  const toggle = () => {
    if (!open) {
      setNews(unread);
      markSeen();
      // Lines about the account and the team belong to no business, so no stream carries them.
      void reload();
    }
    setOpen(!open);
  };
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      align="right"
      rootClassName="static md:relative"
      className="flex max-h-notify w-notify flex-col overflow-hidden p-0 max-md:right-4"
      trigger={
        <Button variant="ghost" aria-haspopup="dialog" aria-expanded={open} className="max-md:min-h-touch max-md:min-w-touch" onClick={toggle}>
          <span className="relative inline-flex">
            <span key={latest} className={latest ? "nudge inline-flex" : "inline-flex"}>
              <Icon as={BellIcon} />
            </span>
            <span className="sr-only">{unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}</span>
            {/* Navy, not amber: unread is news, not something that waits for you. */}
            {unread > 0 ? (
              <span aria-hidden className="num absolute bottom-1/2 left-1/2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-micro font-semibold text-accent-contrast">
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </span>
        </Button>
      }
    >
      <div ref={panel} tabIndex={-1} role="dialog" aria-label="Notifications" className="flex min-h-0 flex-1 flex-col">
        <header className="flex h-toolbar shrink-0 items-center justify-between gap-2 border-b px-3">
          <h2 className="min-w-0 flex-1 text-base font-semibold text-primary">Notifications</h2>
          {news > 0 ? <span className="num text-dense text-muted">{news} new</span> : null}
          <Link href={withBusiness("/app/account", activeSlug)} onClick={() => setOpen(false)} className="lone-link text-dense">
            Choose what rings
          </Link>
        </header>
        <NoticeList onOpen={() => setOpen(false)} />
      </div>
    </Popover>
  );
}
