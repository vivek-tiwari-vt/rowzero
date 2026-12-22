"use client";

import { Button } from "@/components/ui/Button";
import { Note } from "@/components/ui/Note";
import { Skeleton } from "@/components/ui/Skeleton";
import { useReport } from "@/hooks/useReport";
import { describeError } from "@/lib/api/errors";
import type { Decision } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { numbersIn } from "@/lib/report/numbers";
import { failureWords, NOT_CONNECTED, parseBrief } from "@/lib/report/words";
import { refusal } from "@/lib/roles";
import { useAccount } from "@/state/account";
import { useHealth } from "@/state/health";
import { useWorkspace } from "@/state/workspace";
import { Discarded } from "./Discarded";
import { LookedAt } from "./LookedAt";
import { Photo } from "./Photo";
import { Written } from "./Written";
import { WrittenWhen } from "./WrittenWhen";

/** What happened with one order: its picture, and a short report written when asked for. */
export function Report({ order, words }: { order: Decision; words: IndustryWords }) {
  const { noun } = words;
  const report = useReport(order.id);
  const { data: me } = useAccount();
  const { health } = useHealth();
  const { detail } = useWorkspace();
  // The open business may not be this order's.
  const own = detail?.slug === order.workspace_slug ? detail : null;
  const brief = report.brief ?? parseBrief(order.forensic_report);
  const isOld = !brief && order.forensic_report !== null;
  const unconnected = health?.nebius_token_factory.connected === false;
  const refused = refusal(me, "approve");
  const photo = order.evidence_image;
  // What the server counts as this order's own numbers (`decision_facts`).
  const facts = [
    own?.name,
    own?.policy.natural_language_rules,
    own?.policy.class_definitions,
    own?.policy.safe_classes,
    own?.policy.risk_threshold,
    own?.policy.ood_threshold,
    order.masked_payload,
    order.predicted_class,
    order.p_safe,
    order.class_probabilities,
    order.ood_score,
    order.value_at_risk_usd,
    order.recommended_action,
    order.quantile_forecast,
  ];
  const intro = isOld
    ? "An earlier version wrote this report, so it cannot be shown."
    : `The AI looks through this business's ${noun.many} and writes a few sentences. A number it cannot prove is not shown.`;

  return (
    <div className="flex flex-col gap-4">
      {photo ? <Photo path={photo} noun={noun} /> : null}
      {brief ? (
        <>
          {/* A new report starts with nothing opened. */}
          <Written key={`${order.id} ${report.count}`} brief={brief} own={numbersIn(facts)} words={words} />
          <Discarded brief={brief} words={words} />
          <LookedAt queries={brief.ledger} words={words} />
        </>
      ) : report.pending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton />
          <Skeleton />
          <Skeleton className="w-2/3" />
        </div>
      ) : (
        <p className="text-base text-secondary">{intro}</p>
      )}
      <Button variant="quiet" className="self-start" disabled={unconnected || refused !== null} pending={report.pending} onClick={report.write}>
        {brief || isOld ? "Write it again" : "Write a short report"}
      </Button>
      {/* Asked again only when a new report has arrived. */}
      {brief ? <WrittenWhen key={report.count} order={order} /> : null}
      <div aria-live="polite" className="flex flex-col gap-2">
        {report.pending ? (
          <p className="text-dense text-secondary">
            The AI is looking through the {noun.many} and writing. This can take two minutes. You can leave this {noun.one}; the report will be here when you come back.
          </p>
        ) : null}
        {report.error && !report.pending ? <Note tone={describeError(report.error).tone}>{failureWords(report.error)}</Note> : null}
        {report.brief && !report.pending && !report.error ? <p className="sr-only">The report is ready.</p> : null}
        {unconnected ? <p className="text-dense text-secondary">{NOT_CONNECTED}</p> : null}
        {refused ? <p className="text-dense text-secondary">{refused}</p> : null}
      </div>
    </div>
  );
}
