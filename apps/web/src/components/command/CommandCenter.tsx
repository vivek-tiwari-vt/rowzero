"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAutoStart } from "@/hooks/useAutoStart";
import { useApproveRun, useForensicsRun } from "@/hooks/useDecisionActions";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useRowSelection } from "@/hooks/useRowSelection";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { Decision } from "@/lib/api/types";
import { canApprove } from "@/lib/decision";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { DecisionGrid } from "./DecisionGrid";
import type { GridContext } from "./gridColumns";
import { Inspector, type InspectorTab } from "./Inspector";
import { LeftRail } from "./LeftRail";
import { SubToolbar } from "./SubToolbar";
import { useStreamControls } from "./useStreamControls";

const WIDE = 1440;
const DESKTOP = 1024;

const hasRescue = (decision: Decision) => decision.recommended_action !== null;

/** `/`: sub-toolbar, left rail, live decision grid and inspector. Every zone scrolls on its own. */
export function CommandCenter() {
  const { activeSlug, detail, status, error, refresh } = useWorkspace();
  const { state, start, replaceDecision } = useStream();
  const controls = useStreamControls();
  const { selected, select, move } = useRowSelection(state.decisions, hasRescue);
  const approve = useApproveRun(replaceDecision);
  const forensics = useForensicsRun(state.decisions, replaceDecision);

  const [tab, setTab] = useState<InspectorTab>("rescue");
  const [teachOpen, setTeachOpen] = useState(false);
  const [railChoice, setRailChoice] = useState<boolean | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const wide = useMinWidth(WIDE);
  const desktop = useMinWidth(DESKTOP);
  const railOpen = railChoice ?? wide;
  const sheet = !desktop;
  const inspectorVisible = desktop || sheetOpen;

  useAutoStart(activeSlug, detail?.stream, start);

  useShortcuts({
    space: () => void controls.playPause(),
    b: () => void controls.burst(),
    o: () => {
      if (!selected) return;
      setSheetOpen(true);
      setTab("rescue");
      setTeachOpen(true);
    },
    f: () => {
      if (!selected) return;
      setSheetOpen(true);
      setTab("forensics");
      if (forensics.pendingId === null) void forensics.run(selected.id);
    },
    enter: () => {
      if (!selected || tab !== "rescue" || !inspectorVisible) return;
      if (selected.recommended_action && canApprove(selected.execution_status)) void approve.run(selected.id, 0);
    },
    escape: () => setSheetOpen(false),
  });

  const context = useMemo<Omit<GridContext, "signalsWidth"> | null>(
    () =>
      detail
        ? {
            profile: detail.schema_profile,
            levers: detail.controllable_levers,
            valueColumn: detail.value_at_risk_column,
            oodThreshold: detail.policy.ood_threshold,
            hasQuantiles: detail.policy.regression_column !== null,
            policyText: detail.policy.natural_language_rules,
            signalsWidth: 0,
          }
        : null,
    [detail],
  );

  if (status === "error" && error) {
    return (
      <div className="flex h-full flex-col gap-3 p-4">
        <ErrorNote error={error} />
        <div>
          <Button variant="ghost" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <SubToolbar controls={controls} railOpen={railOpen} onRail={() => setRailChoice(!railOpen)} />
      <div className="flex min-h-0 flex-1">
        {railOpen ? <LeftRail detail={detail} /> : null}
        <section aria-label="Live decisions" className="flex min-w-0 flex-1 flex-col bg-canvas">
          {state.error ? (
            <div className="p-4 pb-0">
              <Note tone="critical" title="The stream stopped" role="alert">
                {state.error}
              </Note>
            </div>
          ) : null}
          {controls.error ? (
            <div className="p-4 pb-0">
              <ErrorNote error={controls.error} />
            </div>
          ) : null}
          <div className="min-h-0 flex-1">
            {context ? (
              <DecisionGrid
                decisions={state.decisions}
                context={context}
                selectedId={selected?.id ?? null}
                onSelect={(id) => {
                  select(id);
                  setSheetOpen(true);
                }}
                onMove={move}
                loading={state.connection === "connecting" && state.decisions.length === 0}
                onPlay={() => void controls.playPause()}
              />
            ) : (
              <div className="flex flex-col gap-1 p-4" aria-busy>
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-row" />
                ))}
              </div>
            )}
          </div>
        </section>
        {inspectorVisible ? (
          <Inspector
            decision={selected}
            detail={detail}
            tab={tab}
            onTab={setTab}
            approve={approve}
            teachOpen={teachOpen}
            onTeach={() => setTeachOpen(!teachOpen)}
            forensics={forensics}
            sheet={sheet}
            onClose={() => setSheetOpen(false)}
          />
        ) : null}
      </div>
    </div>
  );
}
