"use client";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { usePolicyUpdate } from "@/hooks/usePolicyActions";
import { describeError } from "@/lib/api/errors";
import { modeOptions } from "@/lib/decision";
import { useToast } from "@/state/toast";
import { useWorkspace } from "@/state/workspace";

export function ModeControl() {
  const { activeSlug, detail, refresh } = useWorkspace();
  const update = usePolicyUpdate(activeSlug);
  const toast = useToast();
  if (!detail) return <Skeleton className="h-control w-switcher" />;

  const { policy } = detail;
  const options = modeOptions(policy.auto_approve_max_cost_usd);
  return (
    <div className="flex items-center gap-3">
      <SegmentedControl
        label="Execution mode"
        options={options}
        value={policy.execution_mode}
        disabled={update.pending}
        onChange={async (mode) => {
          const saved = await update.run({ execution_mode: mode });
          if (!saved) return;
          await refresh();
          toast.push(`Mode set to ${options.find((option) => option.value === mode)?.label ?? mode}`, "neutral");
        }}
      />
      {update.error ? (
        <span role="alert" className="max-w-menu truncate text-dense text-critical" title={update.error.detail}>
          {describeError(update.error).body}
        </span>
      ) : null}
    </div>
  );
}
