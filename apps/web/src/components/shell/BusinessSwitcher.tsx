"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Popover } from "@/components/ui/Popover";
import { Skeleton } from "@/components/ui/Skeleton";
import { businessName } from "@/lib/businessName";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/state/workspace";
import { workspaceIcon } from "./workspaceIcon";

const row = "press flex min-h-row w-full items-center gap-2 rounded-md px-2 text-left text-base hover:bg-subtle max-md:min-h-touch";

export function BusinessSwitcher() {
  const { workspaces, workspacesStatus, activeSlug, setActiveSlug } = useWorkspace();
  const [open, setOpen] = useState(false);
  const active = workspaces.find((workspace) => workspace.slug === activeSlug);

  if (workspacesStatus === "loading") return <Skeleton className="h-control w-badge" />;
  const name = active ? businessName(active) : (workspacesStatus === "error" ? "Businesses not loaded" : "Choose a business");
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      rootClassName="static min-w-0 max-w-menu md:relative"
      className="w-switcher max-w-full"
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
      <ul className="flex max-h-notify flex-col overflow-auto">
        {workspaces.map((workspace) => (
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
              <span className="min-w-0 flex-1 truncate">{businessName(workspace)}</span>
              {workspace.is_yours ? <span className={cn("text-micro", workspace.slug === activeSlug ? "text-secondary" : "text-muted")}>Yours</span> : null}
              {workspace.slug === activeSlug ? <Icon as={Check} /> : null}
            </button>
          </li>
        ))}
        <li className="mt-1 border-t pt-1">
          <Link href="/app/add" onClick={() => setOpen(false)} className={cn(row, "text-secondary")}>
            <Icon as={Plus} />
            Add your data
          </Link>
        </li>
      </ul>
    </Popover>
  );
}
