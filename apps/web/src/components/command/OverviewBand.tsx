"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import { useGuideMark } from "@/hooks/useGuideMark";
import { useElementWidth } from "@/hooks/useElementWidth";
import type { Decision, WorkspaceDetail, WorkspaceKpis } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { KPI_BLOCK, overviewContentWidth, overviewLayout } from "@/lib/overviewLayout";
import { ClassRibbonTile } from "./ClassRibbonTile";
import { KpiTiles } from "./KpiTiles";
import { RiskMapTile } from "./RiskMapTile";
import { ValueAtRiskTile } from "./ValueAtRiskTile";

interface Props {
  detail: WorkspaceDetail | null;
  decisions: readonly Decision[];
  kpis: WorkspaceKpis | null;
  selectedId: string | null;
  onSelectRow: (id: string) => void;
}

/** The 216 px band: KPI tiles, risk map, class ribbon and value at risk, all fed by the stream. */
export function OverviewBand({ detail, decisions, kpis, selectedId, onSelectRow }: Props) {
  const measured = useElementWidth();
  const mark = useGuideMark<HTMLElement>("overview");
  const content = overviewContentWidth(measured.width);
  const strip = content > measured.width;
  const layout = overviewLayout(content);
  if (!detail) {
    return (
      <div className="h-band shrink-0 border-b px-4 py-2" aria-busy>
        <Skeleton className="h-full rounded-lg" />
      </div>
    );
  }
  const classes = Object.keys(detail.policy.class_definitions);
  return (
    // The outer box is what gets measured. The tour marks the scrolling frame: an outline on the wider grid would be cut off.
    <div ref={measured.ref} className="h-band shrink-0 border-b px-4 py-2">
      <section {...mark} id="overview" aria-label="Overview" className={cn("h-full", strip && "no-scrollbar overflow-x-auto")}>
        <div
          className="grid h-full gap-2"
          style={{ width: strip ? content : undefined, gridTemplateColumns: `${KPI_BLOCK}px repeat(${1 + Number(layout.ribbon) + Number(layout.valueAtRisk)}, minmax(0, 1fr))`, gridTemplateRows: "minmax(0, 1fr)" }}
        >
          <KpiTiles kpis={kpis} decisions={decisions} />
          <RiskMapTile decisions={decisions} oodThreshold={detail.policy.ood_threshold} selectedId={selectedId} legendCount={layout.legendCount} onSelectRow={onSelectRow} />
          {layout.ribbon ? (
            <ClassRibbonTile
              decisions={decisions}
              classes={classes}
              safe={detail.policy.safe_classes}
              columns={layout.ribbonColumns}
              names={layout.ribbonNames}
              legendCount={layout.legendCount}
              onSelectRow={onSelectRow}
            />
          ) : null}
          {layout.valueAtRisk ? <ValueAtRiskTile decisions={decisions} longScope={layout.longScope} /> : null}
        </div>
      </section>
    </div>
  );
}
