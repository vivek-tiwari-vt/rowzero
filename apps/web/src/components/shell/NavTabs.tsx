"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId } from "react";
import { TabUnderline, tabClass } from "@/components/ui/Tabs";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/state/workspace";

const TABS = [
  { href: "/", label: "Command center" },
  { href: "/arena", label: "Arena" },
  { href: "/connect", label: "Connect data" },
  { href: "/finops", label: "FinOps" },
] as const;

export function NavTabs() {
  const pathname = usePathname();
  const { activeSlug } = useWorkspace();
  const group = useId();
  return (
    <nav aria-label="Screens" className="no-scrollbar order-last flex h-toolbar w-full min-w-0 items-stretch gap-1 overflow-x-auto whitespace-nowrap pb-px md:order-none md:h-full md:w-auto md:shrink-0 md:gap-2 md:overflow-visible md:pb-0">
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={`${tab.href}?ws=${encodeURIComponent(activeSlug)}`}
            aria-current={active ? "page" : undefined}
            className={cn(tabClass(active), "px-2 md:px-3")}
          >
            {tab.label}
            {active ? <TabUnderline group={group} className="inset-x-2 md:inset-x-3" /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
