"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId } from "react";
import { TabUnderline, tabClass } from "@/components/ui/Tabs";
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
    <nav aria-label="Screens" className="flex h-full shrink-0 items-stretch gap-2 whitespace-nowrap">
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={`${tab.href}?ws=${encodeURIComponent(activeSlug)}`}
            aria-current={active ? "page" : undefined}
            className={tabClass(active)}
          >
            {tab.label}
            {active ? <TabUnderline group={group} /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
