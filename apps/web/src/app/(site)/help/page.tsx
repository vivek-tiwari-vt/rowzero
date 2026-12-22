import type { Metadata } from "next";
import { Article } from "@/components/site/Article";
import { Section } from "@/components/ui/Section";
import { wordsFor } from "@/lib/labels";
import { CHARTS, INDUSTRY_SLUGS, siteMetadata, TERMS } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/help");

const List = ({ items }: { items: ReadonlyArray<readonly [string, string]> }) => (
  <dl className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
    {items.map(([term, meaning]) => (
      <div key={term} className="border-t py-2">
        <dt className="text-base font-medium">{term}</dt>
        <dd className="text-dense text-secondary">{meaning}</dd>
      </div>
    ))}
  </dl>
);

export default function Page() {
  return (
    <Article path="/help">
      <Section title="Words">
        <List items={TERMS} />
      </Section>
      <Section title="Charts" line="Every chart also says this itself, and can be read as a table.">
        <List items={Object.values(CHARTS).map((chart) => [chart.name, chart.reads] as const)} />
      </Section>
      {INDUSTRY_SLUGS.map((slug) => {
        const words = wordsFor(slug);
        return (
          <Section key={slug} title={`Problems in ${words.business.toLowerCase()}`}>
            <List items={Object.values(words.problems).filter((problem) => !problem.safe).map((problem) => [problem.name, problem.plain] as const)} />
          </Section>
        );
      })}
    </Article>
  );
}
