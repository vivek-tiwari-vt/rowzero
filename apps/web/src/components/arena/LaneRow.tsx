import { Num } from "@/components/ui/Num";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { integer, ms, usd } from "@/lib/format";
import { score, type LaneView } from "@/lib/arena";

function Figure({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-dense text-muted">{label}</dt>
      <dd className="num text-base text-primary">{children}</dd>
    </div>
  );
}

function Status({ view, name }: { view: LaneView; name: string }) {
  switch (view.kind) {
    case "idle":
      return <span className="text-base text-muted">Not run</span>;
    case "waiting":
      return <span className="text-base text-muted">Waiting</span>;
    case "stopped":
      return <span className="text-base text-muted">Did not finish</span>;
    case "skipped":
      return <span className="text-base text-secondary">Skipped</span>;
    case "running":
      return (
        <div className="flex w-full items-center gap-3">
          <ProgressBar value={view.total ? view.done / view.total : 0} label={`${name} progress`} className="flex-1" />
          <Num className="shrink-0 text-dense text-secondary">
            {integer(view.done)} of {integer(view.total)}
          </Num>
        </div>
      );
    case "done": {
      const { metrics } = view;
      return (
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <Figure label="Macro-F1">{score(metrics.macro_f1)}</Figure>
          <Figure label="Net saved">{metrics.net_saved_usd === null ? "—" : usd(metrics.net_saved_usd)}</Figure>
          <Figure label="False alarms">{metrics.false_alarms === null ? "—" : integer(metrics.false_alarms)}</Figure>
          <Figure label="P95">{metrics.p95_latency_ms === null ? "—" : ms(metrics.p95_latency_ms)}</Figure>
        </dl>
      );
    }
  }
}

/** A lane is a hairline row, not a card. Under the name: what the API says about the lane (its reason when skipped). */
export function LaneRow({ name, view, detail }: { name: string; view: LaneView; detail: string | null }) {
  return (
    <li className="flex min-h-row items-center gap-6 border-b py-3">
      <div className="flex w-1/3 shrink-0 flex-col gap-1">
        <span className="text-base font-medium text-primary">{name}</span>
        {detail ? <span className="text-dense text-secondary">{detail}</span> : null}
      </div>
      <div className="flex min-w-0 flex-1 items-center">
        <Status view={view} name={name} />
      </div>
    </li>
  );
}
