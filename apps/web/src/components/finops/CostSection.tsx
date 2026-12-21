"use client";

import { useState } from "react";
import { msPerRow, readPrice } from "@/lib/finopsCost";
import { ms } from "@/lib/format";
import { useStream } from "@/state/stream";
import { CostTable } from "./CostTable";
import { CSV_ROW, gpuRow } from "./costRows";
import { FinOpsSection } from "./FinOpsSection";
import { PriceField } from "./PriceField";

export function CostSection() {
  const { telemetry } = useStream().state;
  const [spot, setSpot] = useState("");
  const [onDemand, setOnDemand] = useState("");
  const perRowMs = msPerRow(telemetry);
  const prices = { spot: readPrice(spot), onDemand: readPrice(onDemand) };

  return (
    <FinOpsSection title="Cost per 10,000 decisions" description="Your prices applied to the measured time per row.">
      <p className="max-w-prose text-base text-secondary">
        The API reports no prices, so enter yours.{" "}
        {perRowMs !== null ? (
          <>
            The latest measured time is <span className="num text-primary">{ms(perRowMs)}</span> per row.
          </>
        ) : (
          "No batch has been scored in this page session. Start the stream in the Command center to measure the time per row."
        )}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <PriceField label="Spot price per hour (USD)" value={spot} price={prices.spot} onChange={setSpot} />
        <PriceField label="On-Demand price per hour (USD)" value={onDemand} price={prices.onDemand} onChange={setOnDemand} />
      </div>
      <CostTable rows={[gpuRow("Spot", prices.spot, perRowMs), gpuRow("On-Demand", prices.onDemand, perRowMs), CSV_ROW]} />
      <p className="max-w-prose text-dense text-muted">
        These are your prices applied to measured latency, not billed amounts. The Arena reports the CSV in prompt cost when a Token Factory key and prices are
        configured.
      </p>
    </FinOpsSection>
  );
}
