"use client";

import { TriangleAlert } from "lucide-react";
import { StackedBar } from "@/components/charts/old/StackedBar";
import { Button } from "@/components/ui/Button";
import { CheckDraw } from "@/components/ui/CheckDraw";
import { Chip } from "@/components/ui/Chip";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Tile } from "@/components/ui/Tile";
import { useFinopsDrill } from "@/hooks/useFinopsDrill";
import { drillSegments } from "@/lib/chartData";
import { integer, ms } from "@/lib/format";

function Row({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex min-h-row items-center justify-between gap-4 border-b last:border-b-0">
      <dt className="shrink-0 text-dense text-secondary">{label}</dt>
      <dd className="num min-w-0 break-words text-right text-base text-primary">{children}</dd>
    </div>
  );
}

export function DrillTile() {
  const drill = useFinopsDrill();
  const result = drill.data;
  const segments = result ? drillSegments(result).segments : [];

  return (
    <Tile title="Preemption drill" scope={result ? `${ms(result.recovery_ms)} to recover` : undefined}>
      <div>
        <Button variant="primary" pending={drill.pending} onClick={() => void drill.run()}>
          Simulate preemption
        </Button>
      </div>
      {drill.error ? <ErrorNote error={drill.error} /> : null}
      <StackedBar
        key={result ? `${result.flush_ms}-${result.restore_ms}-${result.refit_ms}` : "none"}
        segments={segments}
        label="Recovery time split into flush, restore and refit"
        empty={result ? null : "Simulate a preemption to fill this"}
      />
      {result ? (
        <>
          <p className="flex items-center gap-2 text-base font-medium">
            {result.zero_loss ? (
              <>
                <CheckDraw />
                <span className="text-safe">Nothing lost</span>
              </>
            ) : (
              <Chip tone="critical" icon={TriangleAlert}>
                Data lost
              </Chip>
            )}
          </p>
          <dl className="flex flex-col">
            <Row label="Total recovery">{ms(result.recovery_ms)}</Row>
            <Row label="Anchors restored">{integer(result.anchors_restored)}</Row>
            <Row label="Bundles restored">{integer(result.bundles_restored)}</Row>
            <div className="flex min-h-row items-center justify-between gap-4">
              <dt className="shrink-0 text-dense text-secondary">Checkpoint store</dt>
              <dd className="min-w-0 break-words text-right font-mono text-dense text-primary">{result.checkpoint_store}</dd>
            </div>
          </dl>
        </>
      ) : null}
    </Tile>
  );
}
