"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Kbd } from "@/components/ui/Kbd";
import { Note } from "@/components/ui/Note";
import { StatusDot } from "@/components/ui/StatusDot";
import { Skeleton } from "@/components/ui/Skeleton";
import type { ApiError } from "@/lib/api/errors";
import type { Decision } from "@/lib/api/types";
import { ledgerFor, parseBrief } from "@/lib/forensics";
import { useHealth } from "@/state/health";
import { EvidenceImage } from "./EvidenceImage";
import { ForensicsTimeline } from "./ForensicsTimeline";
import { MetricCard } from "./MetricCard";
import { Section } from "./Section";

interface Props {
  decision: Decision;
  pending: boolean;
  failure: ApiError | null;
  onRun: () => void;
}

const NOT_CONNECTED = "Token Factory is not connected, so forensics cannot run.";

export function ForensicsTab({ decision, pending, failure, onRun }: Props) {
  const brief = parseBrief(decision.forensic_report);
  const { health } = useHealth();
  const unavailable = health !== null && !health.nebius_token_factory.connected;
  const notice = failure?.status === 503 ? failure.detail : unavailable ? NOT_CONNECTED : null;
  const run = (
    <div className="flex items-center gap-3">
      <Button variant={brief ? "ghost" : "primary"} pending={pending} disabled={unavailable} onClick={onRun}>
        {brief ? "Run again" : "Run forensics"}
      </Button>
      <Kbd>F</Kbd>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {run}
      {notice ? (
        <div role="status" className="flex items-start gap-2 rounded-md bg-subtle p-3 text-base text-primary">
          <span className="flex h-5 items-center">
            <StatusDot state="hollow" />
          </span>
          <p className="min-w-0">{notice}</p>
        </div>
      ) : failure ? (
        <ErrorNote error={failure} />
      ) : null}
      {pending ? (
        <div className="flex flex-col gap-2" aria-busy>
          <Skeleton className="h-6" />
          <Skeleton className="h-8" />
          <Skeleton className="h-row" />
        </div>
      ) : null}
      {!pending && !brief && !failure && !notice ? (
        <EmptyState message="Forensics has not run for this row. It queries a read-only copy of the workspace and keeps only figures a query supports." />
      ) : null}
      {!pending && brief ? (
        <>
          <Section title="Findings">
            {brief.narrative_withheld ? (
              <Note tone="warn" title="Narrative withheld">
                <p>{brief.headline}</p>
                {brief.ungrounded_numbers.length > 0 ? (
                  <p className="mt-1 font-mono text-dense">{brief.ungrounded_numbers.join(", ")}</p>
                ) : null}
              </Note>
            ) : (
              <>
                <p className="text-title font-semibold text-primary">{brief.headline}</p>
                {brief.root_cause_synthesis ? <p className="max-w-prose text-base text-primary">{brief.root_cause_synthesis}</p> : null}
                {brief.recommended_policy_refinement ? (
                  <p className="max-w-prose text-base text-secondary">{brief.recommended_policy_refinement}</p>
                ) : null}
              </>
            )}
          </Section>
          {brief.verified_metrics.length > 0 ? (
            <Section title="Verified figures">
              <ul className="flex flex-col gap-3">
                {brief.verified_metrics.map((metric, at) => (
                  <MetricCard key={`${metric.query_hash}-${at}`} metric={metric} query={ledgerFor(brief.ledger, metric.query_hash)} />
                ))}
              </ul>
            </Section>
          ) : null}
          {brief.rejected_metrics.length > 0 ? (
            <Note tone="warn" title="Figures rejected">
              <ul className="flex flex-col gap-1">
                {brief.rejected_metrics.map((metric, at) => (
                  <li key={`${metric.query_hash}-${at}`}>
                    {metric.label}: {metric.reason}
                  </li>
                ))}
              </ul>
            </Note>
          ) : null}
          <ForensicsTimeline ledger={brief.ledger} />
        </>
      ) : null}
      <EvidenceImage decision={decision} brief={brief} />
    </div>
  );
}
