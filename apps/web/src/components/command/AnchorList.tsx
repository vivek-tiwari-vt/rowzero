"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { StackedBar } from "@/components/charts/old/StackedBar";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Icon } from "@/components/ui/Icon";
import { Note } from "@/components/ui/Note";
import { Num } from "@/components/ui/Num";
import { Switch } from "@/components/ui/Switch";
import { useAnchorToggle } from "@/hooks/usePolicyActions";
import { groupAnchors } from "@/lib/anchors";
import type { Anchor, WorkspaceDetail } from "@/lib/api/types";
import { anchorBalance } from "@/lib/chartData";
import { cn } from "@/lib/cn";
import { compactId } from "@/lib/format";
import { classIdentity, classToken, cssVar } from "@/lib/palette";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { Section } from "./Section";

const LIST_ID = "anchor-list";

/** The anchor count, how the enabled anchors split across classes, and the list behind `Manage anchors`. */
export function AnchorList({ detail }: { detail: WorkspaceDetail }) {
  const { activeSlug, refresh } = useWorkspace();
  const { telemetry } = useStream().state;
  const toggle = useAnchorToggle(activeSlug, refresh);
  const [open, setOpen] = useState(false);
  const classes = Object.keys(detail.policy.class_definitions);
  const safe = detail.policy.safe_classes;
  const identity = classIdentity(classes, safe);
  const balance = anchorBalance(detail.anchors, classes, safe);
  const groups = groupAnchors(detail.anchors, classes);
  const idColumn = detail.schema_profile.columns.find((column) => column.kind === "id")?.name;
  const enabled = detail.anchors.filter((anchor) => anchor.is_enabled).length;
  const unobserved = telemetry ? telemetry.unobserved_classes : balance.unobserved;
  const label = (anchor: Anchor) => String((idColumn ? anchor.row_payload[idColumn] : null) ?? compactId(anchor.id));

  return (
    <Section
      title="Anchors"
      aside={
        <p data-testid="anchor-count" className="text-dense text-muted">
          <Num className="text-secondary">{enabled}</Num> of <Num className="text-secondary">{detail.anchors.length}</Num> on
        </p>
      }
    >
      <StackedBar segments={balance.segments} label="Enabled anchors per class" live empty={balance.total === 0 ? "No anchor is on" : null} />
      {unobserved.length > 0 ? (
        <Note tone="warn" title="Classes without an anchor">
          <span className="font-mono text-dense">{unobserved.join(", ")}</span>
        </Note>
      ) : null}
      <div>
        <Button variant="ghost" aria-expanded={open} aria-controls={LIST_ID} onClick={() => setOpen(!open)} className="-ml-3">
          Manage anchors
          <Icon as={open ? ChevronUp : ChevronDown} />
        </Button>
      </div>
      <Disclosure open={open} id={LIST_ID}>
        <div className="flex flex-col gap-4 pt-1">
          {groups.map((group) => (
            <div key={group.label} className="flex flex-col">
              <p className="flex items-center gap-2 py-1 text-dense font-medium text-secondary">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: cssVar(classToken(identity, group.label)) }} />
                <span className="min-w-0 truncate">{group.label}</span>
                <Num className="text-muted">{group.anchors.length}</Num>
              </p>
              <ul className="flex flex-col">
                {group.anchors.map((anchor) => (
                  <li key={anchor.id} className="border-b">
                    <div className="flex h-row items-center justify-between gap-3">
                      <p className="flex min-w-0 items-baseline gap-2 text-dense">
                        <span className={cn("shrink-0 truncate font-mono text-dense", anchor.is_enabled ? "text-primary" : "text-muted")}>{label(anchor)}</span>
                        <span className="min-w-0 truncate text-muted">{anchor.source === "seed" ? "Seed" : "Operator"}</span>
                      </p>
                      <Switch
                        label={`Use anchor ${label(anchor)}`}
                        checked={anchor.is_enabled}
                        disabled={toggle.busyId === anchor.id}
                        onChange={(next) => void toggle.run(anchor.id, next)}
                      />
                    </div>
                    {toggle.failure?.id === anchor.id ? (
                      <div className="pb-2">
                        <ErrorNote error={toggle.failure.error} />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Disclosure>
    </Section>
  );
}
