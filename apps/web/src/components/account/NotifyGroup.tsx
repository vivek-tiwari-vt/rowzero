"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Icon } from "@/components/ui/Icon";
import { NOTIFY_GROUPS, kindName } from "@/lib/activity";
import { cn } from "@/lib/cn";

interface Props {
  group: (typeof NOTIFY_GROUPS)[number];
  muted: readonly string[];
  disabled: boolean;
  onSet: (kinds: readonly string[], wanted: boolean) => void;
}

/** One name, one tick for all of it, and its kinds. On a phone the kinds are closed until asked for. */
export function NotifyGroup({ group, muted, disabled, onSet }: Props) {
  const [open, setOpen] = useState(false);
  const list = useId();
  const on = group.kinds.filter((kind) => !muted.includes(kind)).length;
  return (
    <Card className="gap-2">
      <div className="flex items-center justify-between gap-2">
        <Checkbox checked={on === group.kinds.length} mixed={on > 0 && on < group.kinds.length} disabled={disabled} onChange={(wanted) => onSet(group.kinds, wanted)}>
          <span className="font-semibold text-primary">{group.name}</span>
        </Checkbox>
        <button type="button" aria-expanded={open} aria-controls={list} onClick={() => setOpen(!open)} className="press num relative inline-flex min-h-control items-center gap-1 rounded-md px-2 text-dense text-muted hover:bg-subtle md:hidden">
          <span className="sr-only">{group.name}, </span>
          {on} of {group.kinds.length} on
          <Icon as={ChevronDown} className={cn("transition-transform", open && "rotate-180")} />
        </button>
      </div>
      <ul id={list} className={cn("flex flex-col", !open && "max-md:hidden")}>
        {group.kinds.map((kind) => (
          <li key={kind}>
            <Checkbox checked={!muted.includes(kind)} disabled={disabled} onChange={(wanted) => onSet([kind], wanted)}>
              {kindName(kind)}
            </Checkbox>
          </li>
        ))}
      </ul>
    </Card>
  );
}
