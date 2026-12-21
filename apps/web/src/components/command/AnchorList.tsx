"use client";

import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { Num } from "@/components/ui/Num";
import { Switch } from "@/components/ui/Switch";
import { useAnchorToggle } from "@/hooks/usePolicyActions";
import type { Anchor, WorkspaceDetail } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { compactId } from "@/lib/format";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { Section } from "./Section";

export function AnchorList({ detail }: { detail: WorkspaceDetail }) {
  const { activeSlug, refresh } = useWorkspace();
  const { telemetry } = useStream().state;
  const toggle = useAnchorToggle(activeSlug, refresh);
  const idColumn = detail.schema_profile.columns.find((column) => column.kind === "id")?.name;
  const enabled = detail.anchors.filter((anchor) => anchor.is_enabled).length;
  const unobserved = telemetry?.unobserved_classes ?? [];
  const label = (anchor: Anchor) => String((idColumn ? anchor.row_payload[idColumn] : null) ?? compactId(anchor.id));

  return (
    <Section
      title="Anchors"
      aside={
        <p className="text-dense text-muted">
          <Num className="text-secondary">{enabled}</Num> of <Num className="text-secondary">{detail.anchors.length}</Num> on
        </p>
      }
    >
      {unobserved.length > 0 ? (
        <Note tone="warn" title="Classes without an anchor">
          <span className="font-mono text-dense">{unobserved.join(", ")}</span>
        </Note>
      ) : null}
      <ul className="flex flex-col">
        {detail.anchors.map((anchor) => (
          <li key={anchor.id} className="border-b">
            <div className="flex items-center justify-between gap-3" style={{ height: 40 }}>
              <p className="flex min-w-0 items-baseline gap-2 text-dense">
                <span className={cn("shrink-0 font-mono text-base", anchor.is_enabled ? "text-primary" : "text-muted")}>{label(anchor)}</span>
                <span className="min-w-0 truncate text-secondary">{anchor.assigned_label}</span>
                {anchor.source === "seed" ? null : <span className="shrink-0 text-muted">Operator</span>}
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
    </Section>
  );
}
