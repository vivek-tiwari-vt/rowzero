import type { PreemptionDrill } from "@/lib/api/types";
import { drillSteps } from "@/lib/finopsDrill";
import { integer, ms } from "@/lib/format";
import { cn } from "@/lib/cn";

export function DrillResult({ drill }: { drill: PreemptionDrill }) {
  const { steps, totalMs } = drillSteps(drill);
  return (
    <div className="flex flex-col gap-4">
      <ol aria-label="Recovery timeline" className="flex flex-col gap-3">
        {steps.map((step) => (
          <li key={step.label} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-4 text-base">
              <span className="text-secondary">{step.label}</span>
              <span className="num text-primary">{ms(step.ms)}</span>
            </div>
            <div aria-hidden className="h-track w-full rounded-sm bg-subtle">
              <div className="h-full rounded-sm bg-secondary" style={{ width: `${step.fraction * 100}%` }} />
            </div>
          </li>
        ))}
      </ol>
      <dl className="flex flex-col">
        <Row label="Total recovery" figure={ms(totalMs)} strong />
        <Row label="Anchors restored" figure={integer(drill.anchors_restored)} />
        <Row label="Bundles restored" figure={integer(drill.bundles_restored)} />
        <div className="flex min-h-row items-baseline justify-between gap-4 border-b py-1">
          <dt className="text-base text-secondary">Decisions and anchors</dt>
          <dd className={cn("text-base font-semibold", drill.zero_loss ? "text-safe" : "text-critical")}>{drill.zero_loss ? "Nothing lost" : "Data lost"}</dd>
        </div>
        <div className="flex min-h-row items-baseline justify-between gap-4 border-b py-1">
          <dt className="text-base text-secondary">Checkpoint store</dt>
          <dd className="min-w-0 break-words font-mono text-dense text-primary">{drill.checkpoint_store}</dd>
        </div>
      </dl>
    </div>
  );
}

function Row({ label, figure, strong = false }: { label: string; figure: string; strong?: boolean }) {
  return (
    <div className="flex min-h-row items-baseline justify-between gap-4 border-b py-1">
      <dt className="text-base text-secondary">{label}</dt>
      <dd className={cn("num text-base text-primary", strong && "font-semibold")}>{figure}</dd>
    </div>
  );
}
