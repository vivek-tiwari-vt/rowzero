"use client";

import { AnimatePresence } from "motion/react";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { Skeleton } from "@/components/ui/Skeleton";
import { useGuideMark } from "@/hooks/useGuideMark";
import { useAutoStart } from "@/hooks/useAutoStart";
import { useApproveRun, useForensicsRun } from "@/hooks/useDecisionActions";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useRowSelection } from "@/hooks/useRowSelection";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { Decision } from "@/lib/api/types";
import { canApprove } from "@/lib/decision";
import { RAIL_DOCKS_FROM, RAIL_OPEN_FROM } from "@/lib/gridLayout";
import { classIdentity } from "@/lib/palette";
import { useGuide } from "@/state/guide";
import { useHealth } from "@/state/health";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { DecisionGrid } from "./DecisionGrid";
import type { GridContext } from "./gridColumns";
import { Inspector, type InspectorTab } from "./Inspector";
import { LeftRail } from "./LeftRail";
import { OverviewBand } from "./OverviewBand";
import { Sheet } from "./Sheet";
import { SubToolbar } from "./SubToolbar";
import { useStreamControls } from "./useStreamControls";

/** From here the inspector is docked; below it, a sheet. */
const DOCKED = 1180;

const hasRescue = (decision: Decision) => decision.recommended_action !== null;

/** `/`: sub-toolbar, overview band, left rail, live decision grid and inspector. Every zone scrolls on its own. */
export function CommandCenter() {
  const { activeSlug, detail, status, error, refresh } = useWorkspace();
  const { state, start, replaceDecision } = useStream();
  const controls = useStreamControls();
  const [inspectorSheet, setInspectorSheet] = useState(false);
  const [tab, setTab] = useState<InspectorTab>("rescue");
  const openRescue = useCallback(() => {
    setInspectorSheet(true);
    setTab("rescue");
  }, []);
  const { selected, select, move } = useRowSelection(state.decisions, hasRescue, openRescue);
  const approve = useApproveRun(replaceDecision);
  const forensics = useForensicsRun(state.decisions, replaceDecision);
  const { health } = useHealth();
  const factoryConnected = health === null || health.nebius_token_factory.connected;

  const [teachOpen, setTeachOpen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(true);
  const [railChoice, setRailChoice] = useState<boolean | null>(null);
  const [railSheet, setRailSheet] = useState(false);
  const inspectorDocked = useMinWidth(DOCKED);
  const railDocks = useMinWidth(RAIL_DOCKS_FROM);
  const railOpenByDefault = useMinWidth(RAIL_OPEN_FROM);
  // The tour opens the rail and the inspector for its own steps, whatever the visitor chose.
  const { stepId } = useGuide();
  const gridMark = useGuideMark<HTMLDivElement>("grid");
  const railOpen = stepId === "anchors" || (railDocks ? (railChoice ?? railOpenByDefault) : railSheet);
  const inspectorShown = inspectorSheet || stepId === "inspector";
  const inspectorVisible = inspectorDocked || inspectorShown;
  const sheetOpen = (!railDocks && railOpen) || (!inspectorDocked && inspectorShown);
  const inspected = selected ?? (stepId === "inspector" ? (state.decisions[0] ?? null) : null);

  useAutoStart(activeSlug, detail?.stream, start);

  const showInspector = (next: InspectorTab) => {
    setInspectorSheet(true);
    setTab(next);
  };

  useShortcuts({
    space: () => void controls.playPause(),
    b: () => void controls.burst(),
    o: () => {
      if (!selected) return;
      showInspector("rescue");
      setTeachOpen(true);
    },
    f: () => {
      if (!selected) return;
      showInspector("forensics");
      if (factoryConnected && forensics.pendingId === null) void forensics.run(selected.id);
    },
    enter: () => {
      if (!selected || tab !== "rescue" || !inspectorVisible) return;
      if (selected.recommended_action && canApprove(selected.execution_status)) void approve.run(selected.id, 0);
    },
    escape: () => {
      setInspectorSheet(false);
      setRailSheet(false);
    },
  });

  const context = useMemo<Omit<GridContext, "signalsWidth" | "deltaScale" | "loaded"> | null>(
    () =>
      detail
        ? {
            profile: detail.schema_profile,
            levers: detail.controllable_levers,
            valueColumn: detail.value_at_risk_column,
            oodThreshold: detail.policy.ood_threshold,
            hasQuantiles: detail.policy.regression_column !== null,
            policyText: detail.policy.natural_language_rules,
            identity: classIdentity(Object.keys(detail.policy.class_definitions), detail.policy.safe_classes),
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

  const inspector = (onClose?: () => void) => (
    <Inspector
      decision={inspected}
      detail={detail}
      tab={tab}
      onTab={setTab}
      approve={approve}
      teachOpen={teachOpen}
      onTeach={() => setTeachOpen(!teachOpen)}
      forensics={forensics}
      onClose={onClose}
    />
  );
  const fresh = controls.running ? state.fresh : [];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <SubToolbar
        controls={controls}
        railOpen={railOpen}
        onRail={() => (railDocks ? setRailChoice(!railOpen) : setRailSheet(!railSheet))}
        overviewOpen={overviewOpen}
        onOverview={() => setOverviewOpen(!overviewOpen)}
      />
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {railDocks && railOpen ? (
          <aside aria-label="Policy and anchors" inert={sheetOpen} className="flex w-rail shrink-0 flex-col border-r bg-panel">
            <LeftRail detail={detail} />
          </aside>
        ) : null}
        <section aria-label="Live decisions" inert={sheetOpen} className="flex min-w-0 flex-1 flex-col bg-canvas">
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
          {overviewOpen ? (
            <OverviewBand
              detail={detail}
              decisions={state.decisions}
              kpis={state.kpis}
              selectedId={selected?.id ?? null}
              onSelectRow={(id) => {
                select(id);
                setInspectorSheet(true);
              }}
            />
          ) : null}
          <div {...gridMark} className="min-h-0 flex-1">
            {context ? (
              <DecisionGrid
                decisions={state.decisions}
                context={context}
                selectedId={selected?.id ?? null}
                fresh={fresh}
                onSelect={(id) => {
                  select(id);
                  setInspectorSheet(true);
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
        {inspectorDocked ? (
          <aside aria-label="Inspector" inert={sheetOpen} className="flex w-inspector shrink-0 flex-col border-l bg-panel">
            {inspector()}
          </aside>
        ) : null}
        <AnimatePresence>
          {!railDocks && railOpen ? (
            <Sheet key="rail" side="left" label="Policy and anchors" onClose={() => setRailSheet(false)}>
              <LeftRail detail={detail} onClose={() => setRailSheet(false)} />
            </Sheet>
          ) : null}
        </AnimatePresence>
        <AnimatePresence>
          {!inspectorDocked && inspectorShown ? (
            <Sheet key="inspector" side="right" label="Inspector" onClose={() => setInspectorSheet(false)}>
              {inspector(() => setInspectorSheet(false))}
            </Sheet>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
