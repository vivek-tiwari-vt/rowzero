"use client";

import { useState } from "react";
import { HeatLegend } from "@/components/charts/old/HeatLegend";
import { Heatmap } from "@/components/charts/old/Heatmap";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Tile } from "@/components/ui/Tile";
import { useWhatIf } from "@/hooks/useDecisionActions";
import { useSweep } from "@/hooks/useSweep";
import type { Decision, Lever, RescueAction } from "@/lib/api/types";
import { leverGrid } from "@/lib/chartData";
import { integer, ms, usdDelta } from "@/lib/format";
import { optionValue } from "@/lib/levers";
import { useWorkspace } from "@/state/workspace";
import { WhatIf } from "./WhatIf";

const current = (decision: Decision, lever: Lever) => String(decision.masked_payload[lever.column] ?? "");

/**
 * Every candidate change for the row, priced by the worker in one call and drawn as a grid of Net ΔEV. A cell prices that
 * combination through the same what-if call as the selects below it. Key it by the decision so its state resets with the row.
 */
export function PricedOptions({ decision, levers }: { decision: Decision; levers: Lever[] }) {
  const { activeSlug } = useWorkspace();
  const risky = decision.recommended_action !== null || decision.execution_status !== "no_action";
  const sweep = useSweep(activeSlug, decision, risky && levers.length > 0);
  const query = useWhatIf();
  const [chosen, setChosen] = useState<Record<string, string>>(() => Object.fromEntries(levers.map((lever) => [lever.column, current(decision, lever)])));

  if (levers.length === 0) return null;

  const price = (next: Record<string, string>) => {
    setChosen(next);
    const overrides = Object.fromEntries(
      levers.filter((lever) => next[lever.column] !== current(decision, lever)).map((lever) => [lever.column, optionValue(lever, next[lever.column] ?? "")]),
    );
    if (Object.keys(overrides).length === 0) query.reset();
    else void query.run(activeSlug, { row: decision.masked_payload, overrides });
  };
  const choose = (lever: Lever, text: string) => price({ ...chosen, [lever.column]: text });
  const choosePriced = (action: RescueAction) =>
    price(Object.fromEntries(levers.map((lever) => [lever.column, lever.column in action.changes ? String(action.changes[lever.column]) : current(decision, lever)])));

  const data = sweep.data;
  const grid = data ? leverGrid(data.sweep, levers, decision.masked_payload, data.recommended_action) : null;
  const scope = data ? `${integer(data.candidates_scored)} priced in ${ms(data.telemetry.gpu_inference_ms)}` : undefined;

  return (
    <div className="flex flex-col gap-3">
      {risky ? (
        <Tile
          title="Every option priced"
          scope={scope}
          surface="elevated"
          empty={sweep.pending ? "Pricing every option on the worker" : undefined}
        >
          {sweep.error ? <ErrorNote error={sweep.error} /> : null}
          {grid ? (
            <div className="flex flex-col gap-3">
              {grid.panels.map((panel) => (
                <div key={panel.label ?? "all"} className="flex flex-col gap-1">
                  {panel.label ? <p className="font-mono text-micro text-muted">{panel.label}</p> : null}
                  <Heatmap<RescueAction | null>
                    grid={panel.grid}
                    label={`Net ΔEV of each priced change, ${grid.columnLever ?? ""} across${grid.rowLever ? ` and ${grid.rowLever} down` : ""}${panel.label ? `, for ${panel.label}` : ""}`}
                    colCaption={grid.columnLever ?? undefined}
                    rowCaption={grid.rowLever ?? undefined}
                    rowCaptionAt="top"
                    mono
                    onSelect={(mark) => {
                      if (mark.ref) choosePriced(mark.ref);
                    }}
                  />
                </div>
              ))}
              <HeatLegend ramp="div" low={usdDelta(-grid.maxAbs)} mid="$0" high={usdDelta(grid.maxAbs)} />
              {grid.unplaced.length > 0 ? (
                <p className="text-dense text-muted">
                  <span className="num text-secondary">{integer(grid.unplaced.length)}</span> priced changes touch levers the grid does not show.
                </p>
              ) : null}
            </div>
          ) : null}
        </Tile>
      ) : null}
      <WhatIf
        decision={decision}
        levers={levers}
        chosen={chosen}
        onChange={choose}
        pending={query.pending}
        error={query.error}
        result={query.data}
        roundTripMs={query.elapsedMs}
      />
    </div>
  );
}
