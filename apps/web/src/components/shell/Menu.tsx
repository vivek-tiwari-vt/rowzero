"use client";

import { AppWindow, Boxes, Cable, ChartColumn, FlaskConical, Home, Inbox, ListChecks, ReceiptText, ScrollText, ShieldCheck, Table, UserRound, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CountBadge } from "@/components/ui/CountBadge";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { PAGES, pageName, withBusiness, type PageGroup } from "@/lib/pages";
import { waitingCount } from "@/lib/stream";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { useWords } from "./useWords";

const ICONS: Record<string, LucideIcon> = {
  "/app": Home,
  "/app/inbox": Inbox,
  "/app/orders": Table,
  "/app/results": ChartColumn,
  "/app/ask": AppWindow,
  "/app/automations": ListChecks,
  "/app/models": Boxes,
  "/app/own-ai": FlaskConical,
  "/app/apps": Cable,
  "/app/add": ReceiptText,
  "/app/proof": ShieldCheck,
  "/app/record": ScrollText,
  "/app/team": Users,
  "/app/account": UserRound,
};
const GROUPS: readonly PageGroup[] = ["Work", "Automate", "Trust", "Account"];

/** The navy menu's groups and names. `folded` leaves the icons, each still named for a pointer and a screen reader. */
export function Menu({ folded = false, onPick }: { folded?: boolean; onPick?: () => void }) {
  const pathname = usePathname();
  const { activeSlug } = useWorkspace();
  const { noun } = useWords();
  const waiting = waitingCount(useStream().state) ?? 0;

  return (
    <nav aria-label="Pages" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-2">
      {GROUPS.map((group) => (
        <div key={group} className={cn("flex flex-col gap-0.5", group === "Account" && "mt-auto border-t border-rail-line pt-2")}>
          {folded || group === "Account" ? null : <p className="px-2 text-micro text-rail-quiet">{group}</p>}
          {PAGES.filter((page) => page.group === group).map((page) => {
            const name = pageName(page, noun.many);
            const count = page.path === "/app/inbox" ? waiting : 0;
            const label = count > 0 ? `${name}, ${count} waiting` : name;
            const active = pathname === page.path;
            return (
              <Link
                key={page.path}
                href={withBusiness(page.path, activeSlug)}
                onClick={onPick}
                aria-current={active ? "page" : undefined}
                aria-label={label}
                title={folded ? label : undefined}
                className={cn(
                  "press relative flex min-h-control items-center gap-2 rounded-md px-2 text-base max-md:min-h-touch",
                  folded && "justify-center",
                  active ? "bg-rail-raised font-medium text-rail-text" : "text-rail-quiet hover:bg-rail-raised hover:text-rail-text",
                )}
              >
                <Icon as={ICONS[page.path] ?? Home} />
                {folded ? null : <span className="min-w-0 flex-1 truncate">{name}</span>}
                <CountBadge count={count} className={folded ? "absolute right-0 top-0" : undefined} />
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
