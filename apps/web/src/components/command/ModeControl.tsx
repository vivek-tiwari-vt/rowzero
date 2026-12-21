"use client";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { usePolicyUpdate } from "@/hooks/usePolicyActions";
import { describeError } from "@/lib/api/errors";
import { modeOptions } from "@/lib/decision";
import { fromMode } from "@/lib/notifications";
import { useNotifications } from "@/state/notifications";
import { useWorkspace } from "@/state/workspace";

export function ModeControl() {
  const { activeSlug, detail, refresh } = useWorkspace();
  const update = usePolicyUpdate(activeSlug);
  const { notify } = useNotifications();
  if (!detail) return <Skeleton className="h-control w-switcher" />;

  const { policy } = detail;
  const options = modeOptions(policy.auto_approve_max_cost_usd);
  return (
    <div className="flex flex-wrap items-center gap-3 md:flex-nowrap">
      <SegmentedControl
        label="Execution mode"
        options={options}
        value={policy.execution_mode}
        disabled={update.pending}
        onChange={async (mode) => {
          const saved = await update.run({ execution_mode: mode });
          if (!saved) return;
          await refresh();
          notify(fromMode(options.find((option) => option.value === mode)?.label ?? mode));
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
