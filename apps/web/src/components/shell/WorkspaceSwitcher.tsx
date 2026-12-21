"use client";

import { ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Num } from "@/components/ui/Num";
import { Popover } from "@/components/ui/Popover";
import { Skeleton } from "@/components/ui/Skeleton";
import { useGuideMark } from "@/hooks/useGuideMark";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/state/workspace";
import { workspaceIcon } from "./workspaceIcon";

export function WorkspaceSwitcher() {
  const { workspaces, workspacesStatus, activeSlug, setActiveSlug } = useWorkspace();
  const [open, setOpen] = useState(false);
  const mark = useGuideMark<HTMLButtonElement>("workspace");
  const active = workspaces.find((workspace) => workspace.slug === activeSlug);

  if (workspacesStatus === "loading") return <Skeleton className="h-control w-badge" />;

  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      rootClassName="static min-w-0 max-w-menu md:relative"
      className="w-switcher max-w-full"
      trigger={
        <button
          type="button"
          {...mark}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          aria-label={active?.name}
          title={active?.name}
          className="press hit inline-flex h-control max-w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-md px-2 text-base font-medium text-primary hover:bg-subtle"
        >
          <Icon as={workspaceIcon(active?.industry_template ?? null)} className="text-secondary" />
          <span className="min-w-0 truncate">{active?.name ?? (workspacesStatus === "error" ? "Workspaces unavailable" : activeSlug)}</span>
          <Icon as={ChevronDown} className="text-muted" />
        </button>
      }
    >
      <ul role="menu" className="flex flex-col">
        {workspaces.map((workspace) => (
          <li key={workspace.slug} role="none">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={workspace.slug === activeSlug}
              onClick={() => {
                setActiveSlug(workspace.slug);
                setOpen(false);
              }}
              className={cn(
                "press flex min-h-row w-full items-center gap-2 rounded-md px-2 text-left text-base hover:bg-subtle",
                workspace.slug === activeSlug ? "text-primary" : "text-secondary",
              )}
            >
              <Icon as={workspaceIcon(workspace.industry_template)} />
              <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
              <Num unit="anchors" className="text-primary">
                {workspace.anchor_count}
              </Num>
            </button>
          </li>
        ))}
        <li role="none" className="mt-1 border-t pt-1">
          <Link
            href={`/connect?ws=${encodeURIComponent(activeSlug)}`}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="press flex min-h-row items-center gap-2 rounded-md px-2 text-base text-secondary hover:bg-subtle hover:text-primary"
          >
            <Icon as={Plus} />
            Connect your data
          </Link>
        </li>
      </ul>
    </Popover>
  );
}
