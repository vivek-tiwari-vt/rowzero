"use client";

import { BarRows } from "@/components/charts/old/BarRows";
import { Bullet } from "@/components/charts/old/Bullet";
import { RangeBar } from "@/components/charts/old/RangeBar";
import { Note } from "@/components/ui/Note";
import { Odometer } from "@/components/ui/Odometer";
import { Tile } from "@/components/ui/Tile";
import type { ApiError } from "@/lib/api/errors";
import type { Decision, WorkspaceDetail } from "@/lib/api/types";
import { forecastRange, probabilityBars } from "@/lib/chartData";
import { actionsOf } from "@/lib/decision";
import { compact, usd, usdDelta } from "@/lib/format";
import { ActionsSection } from "./ActionsSection";
import { PayloadList } from "./PayloadList";
import { PricedOptions } from "./PricedOptions";
import { StateChip } from "./StateChip";
import { TeachForm } from "./TeachForm";

interface Props {
  decision: Decision;
  detail: WorkspaceDetail;
  approve: {
    run: (id: string, index: number) => Promise<unknown>;
    pending: { id: string; index: number } | null;
    failure: { id: string; index: number; error: ApiError } | null;
  };
  teachOpen: boolean;
  onTeach: () => void;
}

export function RescueTab({ decision, detail, approve, teachOpen, onTeach }: Props) {
  const recommended = actionsOf(decision)[0];
  const classes = Object.keys(detail.policy.class_definitions);
  const regression = detail.policy.regression_column;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="min-w-0 truncate font-mono text-title font-semibold text-primary">{decision.external_row_id}</h2>
          <StateChip status={decision.execution_status} />
        </div>
        <p className="flex items-baseline gap-2">
          <span className="text-dense text-muted">Value at risk</span>
          <span className="num text-base text-primary">{usd(decision.value_at_risk_usd)}</span>
        </p>
        {recommended ? (
          <>
            <div>
              <p className="text-dense text-muted">Net ΔEV of the recommended action</p>
              <Odometer value={usdDelta(recommended.delta_ev_usd)} className="text-display font-semibold text-primary" />
            </div>
            <Tile title="Chance of a safe outcome" scope="before and after" surface="elevated">
              <Bullet before={decision.p_safe} after={recommended.p_safe_after} label="Chance of a safe outcome before and after the recommended action" />
            </Tile>
          </>
        ) : decision.execution_status === "no_viable_action" ? (
          <Note tone="critical" title="No rescue">
            No lever change recovers more than it costs for this row.
          </Note>
        ) : (
          <p className="text-base text-secondary">No action is needed for this row.</p>
        )}
      </header>

      <PricedOptions key={decision.id} decision={decision} levers={detail.controllable_levers} />
      <ActionsSection key={`actions-${decision.id}`} decision={decision} approve={approve} />

      <Tile title="Class probabilities" scope="this row" surface="elevated">
        <BarRows
          rows={probabilityBars(decision, classes, detail.policy.safe_classes)}
          max={1}
          label={`Probability of each class for ${decision.external_row_id}`}
        />
      </Tile>
      {regression ? (
        <Tile title="Forecast range" scope={regression} surface="elevated">
          <RangeBar range={forecastRange(decision.quantile_forecast)} format={compact} label={`Forecast range of ${regression} for ${decision.external_row_id}`} />
        </Tile>
      ) : null}

      <PayloadList decision={decision} profile={detail.schema_profile} />
      <TeachForm key={`teach-${decision.id}`} decision={decision} classes={classes} open={teachOpen} onToggle={onTeach} />
    </div>
  );
}
