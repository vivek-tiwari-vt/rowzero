"use client";

import { ChartColumn, Home, Inbox, Menu as MenuIcon, ScrollText } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { CountBadge } from "@/components/ui/CountBadge";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { pageAt, withBusiness } from "@/lib/pages";
import { waitingCount } from "@/lib/stream";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { Menu } from "./Menu";
import { ThemeToggle } from "./ThemeToggle";

const ITEMS = [
  { path: "/app", icon: Home },
  { path: "/app/inbox", icon: Inbox },
  { path: "/app/results", icon: ChartColumn },
  { path: "/app/record", icon: ScrollText },
] as const;

const item = "flex min-h-touch min-w-0 flex-1 flex-col items-center justify-start gap-0.5 px-1 py-2 text-center text-micro";

/** The menu on a phone: four pages, and everything else behind More. */
export function BottomBar() {
  const pathname = usePathname();
  const { activeSlug } = useWorkspace();
  const [more, setMore] = useState(false);
  const waiting = waitingCount(useStream().state) ?? 0;
  return (
    <>
      <nav aria-label="Main pages" data-rail className="flex shrink-0 bg-rail md:hidden">
        {ITEMS.map(({ path, icon }) => {
          const name = pageAt(path).name;
          const count = path === "/app/inbox" ? waiting : 0;
          return (
            <Link key={path} href={withBusiness(path, activeSlug)} aria-current={pathname === path ? "page" : undefined} aria-label={count > 0 ? `${name}, ${count} waiting` : name} className={cn(item, pathname === path ? "bg-rail-raised text-rail-text" : "text-rail-quiet")}>
              <span className="relative inline-flex">
                <Icon as={icon} />
                <CountBadge count={count} className="absolute -top-2 left-3" />
              </span>
              {name}
            </Link>
          );
        })}
        <button type="button" aria-haspopup="dialog" onClick={() => setMore(true)} className={cn(item, "text-rail-quiet")}>
          <Icon as={MenuIcon} />
          More
        </button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="All pages">
        <div data-rail className="flex rounded-md bg-rail">
          <Menu onPick={() => setMore(false)} />
        </div>
        <ThemeToggle named />
      </Modal>
    </>
  );
}
