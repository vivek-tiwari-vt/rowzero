"use client";

import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useFinopsDrill } from "@/hooks/useFinopsDrill";
import { formatAs } from "@/lib/format";

/** Three rows of BarRows at their tallest, which holds a name of two lines, so the card is as tall before as after. */
const ROWS = 3 * 48;

/** The recovery drill: the model worker saves what it holds, is emptied and builds it up again. */
export function Drill() {
  const drill = useFinopsDrill();
  const result = drill.data;
  const steps = result
    ? [
        { id: "save", label: "Save what it holds", value: result.flush_ms },
        { id: "restore", label: "Load it again", value: result.restore_ms },
        { id: "ready", label: "Get ready to answer", value: result.refit_ms },
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      {/* One line with its button, which stays where it is so it keeps the focus; the chart comes below once there is one. */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-pretty text-base text-secondary">A rented machine can be taken back at any time. This times saving, loading and getting ready again.</p>
          <Button variant="quiet" pending={drill.pending} onClick={() => void drill.run()}>
            Try a recovery now
          </Button>
        </div>
      </Card>
      {drill.error ? <ErrorNote error={drill.error} /> : null}
      {result ? (
        <ChartCard
          height={ROWS}
          words={{
            finding: result.zero_loss
              ? `It was back in ${formatAs("ms", result.recovery_ms)} and lost nothing`
              : `It was back in ${formatAs("ms", result.recovery_ms)}, but something was lost`,
            shows: "How long saving, loading and getting ready again took.",
            howToRead: "Each bar is one step. The machine is not really taken away.",
            source: `The drill just run: ${result.anchors_restored} examples restored.`,
            table: { head: ["Step", "Time"], rows: steps.map((step) => [step.label, formatAs("ms", step.value)]) },
          }}
        >
          {() => <BarRows rows={steps} format="ms" height={ROWS} />}
        </ChartCard>
      ) : null}
    </div>
  );
}
