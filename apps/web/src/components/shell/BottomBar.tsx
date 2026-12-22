"use client";

import { Menu as MenuIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { CountBadge } from "@/components/ui/CountBadge";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { pageAt, pageName, withBusiness } from "@/lib/pages";
import { waitingCount } from "@/lib/stream";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { Menu, PAGE_ICONS } from "./Menu";
import { ThemeToggle } from "./ThemeToggle";
import { useWords } from "./useWords";

const PATHS = ["/app", "/app/inbox", "/app/orders", "/app/results"];

const item = "flex min-h-touch min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-1 text-center text-micro";
const pill = "relative inline-flex rounded-full px-3 py-0.5";

/** The menu on a phone: four pages, and everything else behind More. */
export function BottomBar() {
  const pathname = usePathname();
  const { activeSlug } = useWorkspace();
  const { noun } = useWords();
  const [more, setMore] = useState(false);
  const waiting = waitingCount(useStream().state) ?? 0;
  return (
    <>
      <nav aria-label="Main pages" data-rail className="flex shrink-0 bg-rail md:hidden">
        {PATHS.map((path) => {
          const page = pageAt(path);
          const name = pageName(page, noun.many);
          const count = path === "/app/inbox" ? waiting : 0;
          const active = pathname === path;
          return (
            <Link key={path} href={withBusiness(path, activeSlug)} aria-current={active ? "page" : undefined} aria-label={count > 0 ? `${name}, ${count} waiting` : name} className={cn(item, active ? "font-semibold text-rail-text" : "text-rail-quiet")}>
              <span className={cn(pill, active && "bg-rail-raised")}>
                <Icon as={PAGE_ICONS[path] ?? MenuIcon} />
                <CountBadge count={count} className="absolute -top-1 left-8" />
              </span>
              <span className="max-w-full truncate">{page.short ?? name}</span>
            </Link>
          );
        })}
        <button type="button" aria-haspopup="dialog" onClick={() => setMore(true)} className={cn(item, "text-rail-quiet")}>
          <span className={pill}>
            <Icon as={MenuIcon} />
          </span>
          More
        </button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="All pages" isDrawer>
        <Menu onSheet onPick={() => setMore(false)} />
        <span className="-ml-3 self-start">
          <ThemeToggle named />
        </span>
      </Modal>
    </>
  );
}
