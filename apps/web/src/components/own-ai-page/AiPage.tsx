"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { Stale } from "@/components/own-ai/Stale";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAiCard } from "@/hooks/useAiCard";
import { useHubModel } from "@/hooks/useHub";
import { visitorNote } from "@/lib/own-ai/licence";
import { makerOf, WAYS } from "@/lib/own-ai/words";
import { AskBox } from "./AskBox";

/** The page for users of an AI someone opened. No menu of the app. */
export function AiPage({ slug }: { slug: string }) {
  const { card, error, reload, ask, thumbs } = useAiCard(slug);
  const base = useHubModel(card?.base ?? null);
  if (!card) {
    return (
      <PageColumn isNarrow>
        {error?.status === 404 ? <EmptyState message="No AI is open at this address." /> : error ? <LoadError error={error} onRetry={reload} /> : <Skeleton className="h-band" />}
      </PageColumn>
    );
  }
  const rows = [{ id: "score", label: WAYS[card.way].name, value: card.score, low: card.low, high: card.high }];
  return (
    <PageColumn isNarrow>
      <PageHeader title={card.name} question={card.goal} />
      <Stale error={error} />
      {card.awake === "asleep" ? (
        <p className="text-base text-warn" role="status">
          This AI is asleep, so it cannot answer. Only its owner can wake it, which takes a few minutes.
        </p>
      ) : card.awake === "waking" ? (
        <p className="text-base text-warn" role="status">
          This AI is waking. This takes a few minutes.
        </p>
      ) : null}
      <AskBox card={card} ask={ask} thumbs={thumbs} />
      <Section title="How good is it?" line={`Its score on ${card.exam_rows} examples it never learned from. It can be wrong.`}>
        <ChartCard
          height={64}
          words={{
            finding: `It scored ${Math.round(card.score)} out of 100, between ${Math.round(card.low)} and ${Math.round(card.high)}`,
            shows: "The score on a sealed exam, recomputed by a referee from the stored answers.",
            howToRead: "The dot is the score. The line is where it would lie in 95 of 100 such exams.",
            source: `${card.exam_rows} exam examples.`,
            table: { head: ["Score", "Low", "High"], rows: [[Math.round(card.score), Math.round(card.low), Math.round(card.high)]] },
          }}
        >
          {() => <ScoreLadder rows={rows} domain={[0, 100]} />}
        </ChartCard>
      </Section>
      <Section title="What it is made of" line={`${WAYS[card.way].name}: ${card.base ?? WAYS[card.way].real}.`}>
        {card.base ? (
          <p className="break-words text-base text-secondary">
            Model:{" "}
            <a className="text-accent-text underline" href={`https://huggingface.co/${card.base}`} rel="noreferrer" target="_blank">
              {card.base}
            </a>
            , made by {makerOf(card.base)}. {base.model ? visitorNote(base.model.licence) : "Its licence is on that page."}
          </p>
        ) : null}
        {card.credits.length ? (
          <ul className="flex flex-col gap-1 text-base text-secondary">
            {card.credits.map((credit) => (
              <li key={credit.address} className="break-words">
                Data:{" "}
                <a className="text-accent-text underline" href={credit.address} rel="noreferrer" target="_blank">
                  {credit.title}
                </a>
                . {visitorNote(credit.licence)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-secondary">Its examples came from its owner.</p>
        )}
      </Section>
    </PageColumn>
  );
}
