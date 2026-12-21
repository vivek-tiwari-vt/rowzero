import { CONFIDENCE_EDGES, OOD_BIN_COUNT } from "./chartData.ts";

/** Lower edge of each OOD bin, top row first: `0.8`, `0.6`, `0.4`, `0.2`, `0`. For a risk map too narrow for ranges. */
export const oodRowLabels = (): string[] =>
  Array.from({ length: OOD_BIN_COUNT }, (_, row) => {
    const edge = (OOD_BIN_COUNT - 1 - row) / OOD_BIN_COUNT;
    return edge === 0 ? "0" : edge.toFixed(1);
  });

/** Lower edge of each confidence bin as a percent, the first bin being everything under the next edge: `<50`, `50`, `60`, `70`, `80`, `90`. */
export const confidenceColLabels = (): string[] =>
  CONFIDENCE_EDGES.slice(0, -1).map((edge, col) => (col === 0 ? `<${Math.round(CONFIDENCE_EDGES[1] * 100)}` : String(Math.round(edge * 100))));
