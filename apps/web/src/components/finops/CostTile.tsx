"use client";

import { useState } from "react";
import { BarRows } from "@/components/charts/old/BarRows";
import { Tile } from "@/components/ui/Tile";
import { costBars, CSV_ROW, gpuRow, msPerRow, readPrice } from "@/lib/finopsCost";
import { ms } from "@/lib/format";
import { useStream } from "@/state/stream";
import { PriceField } from "./PriceField";

export function CostTile() {
  const { telemetry } = useStream().state;
  const [spot, setSpot] = useState("");
  const [onDemand, setOnDemand] = useState("");
  const perRowMs = msPerRow(telemetry);
  const prices = { spot: readPrice(spot), onDemand: readPrice(onDemand) };
  const rows = [gpuRow("Spot", prices.spot, perRowMs), gpuRow("On-Demand", prices.onDemand, perRowMs), CSV_ROW];

  return (
    <Tile title="Cost per 10,000 decisions" scope={perRowMs !== null ? `${ms(perRowMs)} per row, latest batch` : undefined}>
      <div className="grid grid-cols-2 gap-3">
        <PriceField label="Spot price per hour (USD)" value={spot} price={prices.spot} onChange={setSpot} />
        <PriceField label="On-Demand price per hour (USD)" value={onDemand} price={prices.onDemand} onChange={setOnDemand} />
      </div>
      <BarRows rows={costBars(rows)} label="Cost per 10,000 decisions by option" />
      <p className="text-micro text-muted">
        {perRowMs === null ? "No batch has been scored in this page session; start the stream in the Command center to measure the time per row. " : ""}
        Your prices applied to the measured time per row, not billed amounts. The Arena reports the CSV in prompt cost.
      </p>
    </Tile>
  );
}
