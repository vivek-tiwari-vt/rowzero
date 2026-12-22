import { HeatCell } from "@/components/charts/old/HeatCell";
import { Num } from "@/components/ui/Num";
import type { Decision, Lever, SchemaProfile } from "@/lib/api/types";
import { describeChanges } from "@/lib/decision";
import { compact, integer, pct } from "@/lib/format";
import { OOD_WATCH, oodBand, type OodBand } from "@/lib/ood";
import { classToken, cssVar, type SeriesKey } from "@/lib/palette";
import { fitSignals, pickSignals } from "@/lib/signals";
import { DeltaChip } from "./DeltaChip";
import { StateChip } from "./StateChip";

export function RowCell({ decision }: { decision: Decision }) {
  return <span className="block truncate font-mono text-dense text-primary">{decision.external_row_id}</span>;
}

export function SignalsCell({
  decision,
  profile,
  levers,
  valueColumn,
  policyText,
  width,
}: {
  decision: Decision;
  profile: SchemaProfile;
  levers: Lever[];
  valueColumn: string;
  policyText: string;
  width: number;
}) {
  const signals = fitSignals(pickSignals(decision.masked_payload, profile, levers, valueColumn, 4, policyText), width);
  return (
    // Value first and never cut; only the last pair's key gives way, with an ellipsis.
    <span className="flex h-4 items-baseline gap-3 overflow-hidden whitespace-nowrap">
      {signals.map((signal, at) => (
        <span key={signal.name} className={at === signals.length - 1 ? "flex min-w-0 items-baseline gap-1" : "flex shrink-0 items-baseline gap-1"}>
          <span className="num shrink-0 text-dense text-primary">{signal.value}</span>
          <span className="truncate font-mono text-micro text-muted">{signal.name}</span>
        </span>
      ))}
    </span>
  );
}

/** The class dot, its name and probability, and a 4 px bar of that probability, all in the class colour. */
export function PredictionCell({ decision, identity }: { decision: Decision; identity: Readonly<Record<string, SeriesKey>> }) {
  const probability = decision.class_probabilities[decision.predicted_class] ?? 0;
  const color = cssVar(classToken(identity, decision.predicted_class));
  const share = Math.min(1, Math.max(0, Number.isFinite(probability) ? probability : 0));
  return (
    <span className="flex flex-col gap-1">
      <span className="flex items-center gap-2">
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 flex-1 truncate text-dense text-primary">{decision.predicted_class}</span>
        <Num className="shrink-0 text-dense text-secondary">{pct(probability)}</Num>
      </span>
      <span role="progressbar" aria-label={`Probability of ${decision.predicted_class}`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={share} className="block h-track overflow-hidden rounded-sm bg-subtle">
        <span className="block h-full rounded-sm" style={{ width: `${share * 100}%`, background: color }} />
      </span>
    </span>
  );
}

export function QuantileCell({ decision }: { decision: Decision }) {
  const forecast = decision.quantile_forecast;
  if (!forecast) return <span className="text-dense text-muted">—</span>;
  const show = (key: string) => compact(forecast[key] ?? Number.NaN);
  return (
    <Num className="whitespace-nowrap text-dense text-primary">
      {show("p50")} / {show("p90")}
    </Num>
  );
}

const WORD: Record<OodBand, string> = { nominal: "In distribution", watch: "Drifting", drift: "Out of distribution" };

export function OodCell({ decision, threshold }: { decision: Decision; threshold: number }) {
  const band = oodBand(decision.ood_score, threshold);
  return (
    <span className="inline-flex items-center justify-end gap-1">
      <HeatCell value={decision.ood_score} threshold={threshold} watch={OOD_WATCH} label={`${WORD[band]}, OOD score ${decision.ood_score.toFixed(2)}`} />
      <Num className="text-dense text-primary">{decision.ood_score.toFixed(2)}</Num>
    </span>
  );
}

export function RescueCell({ decision, deltaScale, loaded }: { decision: Decision; deltaScale: number; loaded: number }) {
  const action = decision.recommended_action;
  if (!action) return null;
  const changes = describeChanges(action.changes, decision.masked_payload);
  const first = changes[0];
  const text = first ? `${first.from} → ${first.to}${changes.length > 1 ? ` +${changes.length - 1}` : ""}` : "";
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="min-w-0 flex-1 truncate text-right font-mono text-micro text-secondary" title={changes.map((c) => `${c.column} ${c.from} → ${c.to}`).join(", ")}>
        {text}
      </span>
      <DeltaChip value={action.delta_ev_usd} maxAbs={deltaScale} scope={`the largest of the ${integer(loaded)} loaded rows`} />
    </span>
  );
}

export function StateCell({ decision }: { decision: Decision }) {
  return <StateChip status={decision.execution_status} />;
}
