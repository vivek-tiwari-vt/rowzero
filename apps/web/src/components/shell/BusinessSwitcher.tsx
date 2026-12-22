"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Popover } from "@/components/ui/Popover";
import { Skeleton } from "@/components/ui/Skeleton";
import { businessName, plainName } from "@/lib/businessName";
import { cn } from "@/lib/cn";
import { useAccount } from "@/state/account";
import { withBusiness } from "@/lib/pages";
import { useWorkspace } from "@/state/workspace";
import { workspaceIcon } from "./workspaceIcon";

const row = "press flex min-h-row w-full items-center gap-2 rounded-md px-2 py-1 text-left text-base hover:bg-subtle max-md:min-h-touch";

export function BusinessSwitcher() {
  const { workspaces, workspacesStatus, activeSlug, setActiveSlug } = useWorkspace();
  const { data: me } = useAccount();
  const [open, setOpen] = useState(false);
  const active = workspaces.find((workspace) => workspace.slug === activeSlug);

  if (workspacesStatus === "loading") return <Skeleton className="h-control w-badge" />;
  const name = active ? businessName(active) : (workspacesStatus === "error" ? "Businesses not loaded" : "Choose a business");
  // A team's copy is named like the demo it was copied from, so the two stand under their own headings.
  const groups = [
    { title: "Ready to try", items: workspaces.filter((workspace) => !workspace.is_yours) },
    { title: me?.user ? "Your team's" : "Added by you", items: workspaces.filter((workspace) => workspace.is_yours) },
  ].filter((group) => group.items.length > 0);
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      rootClassName="static min-w-0 max-w-menu md:relative"
      className="w-switcher max-md:left-4"
      trigger={
        <button
          type="button"
          aria-haspopup="true"
          aria-expanded={open}
          aria-label={`Business: ${name}`}
          title={name}
          onClick={() => setOpen(!open)}
          className="press inline-flex h-control min-w-0 max-w-full items-center gap-2 rounded-md px-2 text-base font-medium text-primary hover:bg-subtle max-md:min-h-touch"
        >
          <Icon as={workspaceIcon(active?.industry_template ?? null)} className="text-secondary max-md:hidden" />
          <span className="min-w-0 truncate">{name}</span>
          <Icon as={ChevronDown} className="text-muted" />
        </button>
      }
    >
      <ul className="gutter flex max-h-notify flex-col overflow-auto">
        {groups.map((group) => (
          <li key={group.title}>
            <p className="px-2 pt-2 text-micro text-muted">{group.title}</p>
            <ul aria-label={group.title}>
              {group.items.map((workspace) => (
                <li key={workspace.slug}>
                  <button
                    type="button"
                    aria-current={workspace.slug === activeSlug ? "true" : undefined}
                    onClick={() => {
                      setActiveSlug(workspace.slug);
                      setOpen(false);
                    }}
                    className={cn(row, workspace.slug === activeSlug ? "bg-accent-soft text-primary" : "text-secondary")}
                  >
                    <Icon as={workspaceIcon(workspace.industry_template)} />
                    <span className="min-w-0 flex-1 break-words">{plainName(businessName(workspace))}</span>
                    {workspace.slug === activeSlug ? <Icon as={Check} /> : null}
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
        <li className="mt-1 border-t pt-1">
          <Link href={withBusiness("/app/add", activeSlug)} onClick={() => setOpen(false)} className={cn(row, "text-secondary")}>
            <Icon as={Plus} />
            Add your data
          </Link>
        </li>
      </ul>
    </Popover>
  );
}
