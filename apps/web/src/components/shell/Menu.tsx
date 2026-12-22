"use client";

import { AppWindow, Boxes, Cable, ChartColumn, FlaskConical, Home, Inbox, ListChecks, ReceiptText, ScrollText, ShieldCheck, Table, UserRound, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CountBadge } from "@/components/ui/CountBadge";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { PAGES, pageName, withBusiness, type PageGroup } from "@/lib/pages";
import { useWorkspace } from "@/state/workspace";
import { useWords } from "./useWords";

export const PAGE_ICONS: Record<string, LucideIcon> = {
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

/**
 * The menu's groups and names. `folded` leaves the icons, each still named for a pointer and a screen reader. `onSheet`
 * wears the colours of the surface it lies on instead of the navy of the side menu.
 */
export function Menu({ folded = false, onSheet = false, onPick }: { folded?: boolean; onSheet?: boolean; onPick?: () => void }) {
  const pathname = usePathname();
  const { activeSlug, workspaces } = useWorkspace();
  const { noun } = useWords();
  const waiting = workspaces.find((workspace) => workspace.slug === activeSlug)?.waiting ?? 0;

  return (
    <nav aria-label="Pages" className={cn("flex min-h-0 flex-1 flex-col gap-4", onSheet ? "-mx-2" : "overflow-y-auto p-2")}>
      {GROUPS.map((group) => (
        <div key={group} className={cn("flex flex-col gap-0.5", group === "Account" && cn("mt-auto border-t pt-2", !onSheet && "border-rail-line"))}>
          {folded || group === "Account" ? null : <p className={cn("px-2 text-micro", onSheet ? "text-muted" : "text-rail-quiet")}>{group}</p>}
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
                aria-label={folded ? label : undefined}
                title={folded ? label : undefined}
                className={cn(
                  "press relative flex min-h-control items-center gap-2 rounded-md px-2 text-base max-md:min-h-touch",
                  folded && "justify-center",
                  onSheet
                    ? active
                      ? "bg-accent-soft font-medium text-primary"
                      : "text-secondary hover:bg-subtle hover:text-primary"
                    : active
                      ? "bg-rail-raised font-medium text-rail-text"
                      : "text-rail-quiet hover:bg-rail-raised hover:text-rail-text",
                )}
              >
                <Icon as={PAGE_ICONS[page.path] ?? Home} />
                {folded ? null : <span className="min-w-0 flex-1 truncate">{name}</span>}
                <CountBadge count={count} className={folded ? "absolute right-0 top-0" : undefined} />
                {folded || count === 0 ? null : <span className="sr-only">, {count} waiting</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
