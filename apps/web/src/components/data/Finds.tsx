"use client";

import { CardRow } from "@/components/ui/CardRow";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import type { useNews } from "@/hooks/useNews";
import { problemOf, type IndustryWords } from "@/lib/labels";
import { FindCard } from "./FindCard";

type Props = ReturnType<typeof useNews> & { slug: string; words: IndustryWords; can: readonly string[] | undefined };

/** What the web search found, shown only once there is something. No page is called true, a warning or advice. */
export function Finds({ news, answer, slug, words, can }: Props) {
  // A server from before the web search has no such address, which is the same as nothing found.
  if (news.error && !news.data) return news.error.status === 404 ? null : <LoadError error={news.error} onRetry={news.reload} />;
  if (!news.data?.length) return null;
  const may = can?.includes("change_rules") ?? false;
  return (
    <Section title="What it read on official sites" line={`Pages found about your known problems. Each only offers a rule.${can && !may ? " Your role cannot change the rules." : ""}`}>
      {answer.error ? <ErrorNote error={answer.error} /> : null}
      <CardRow>
        {news.data.map((find) => (
          <FindCard key={find.id} find={find} problem={problemOf(words, find.problem).name} slug={slug} may={may} answer={answer} />
        ))}
      </CardRow>
    </Section>
  );
}
