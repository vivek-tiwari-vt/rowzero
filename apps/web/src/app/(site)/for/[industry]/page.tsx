import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Drawing } from "@/components/site/Drawing";
import { Industry } from "@/components/site/Industry";
import { ButtonLink } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { wordsFor } from "@/lib/labels";
import { INDUSTRY_SLUGS } from "@/lib/site";

interface Props {
  params: Promise<{ industry: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = () => INDUSTRY_SLUGS.map((industry) => ({ industry }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const words = wordsFor((await params).industry);
  return { title: words.business, description: `RowZero for ${words.business}: which ${words.noun.many} are about to go wrong, what each fix is worth, and which one to start.` };
}

export default async function Page({ params }: Props) {
  const { industry } = await params;
  if (!(INDUSTRY_SLUGS as readonly string[]).includes(industry)) notFound();
  const words = wordsFor(industry);
  const problems = Object.values(words.problems).filter((problem) => !problem.safe);
  const header = (
    <div className="on-rail flex flex-wrap items-center justify-between gap-6">
      <div className="flex min-w-0 flex-col items-start gap-3">
        <h1 className="break-words text-hero font-medium">{words.business}</h1>
        <p className="max-w-prose text-lede">{`It checks every ${words.noun.one} and asks: will this go well?`}</p>
        <p className="max-w-prose text-base text-rail-quiet">{`Going well means: ${words.goesWell}.`}</p>
        <ButtonLink href={`/app?ws=${industry}`} variant="primary">
          Try it
        </ButtonLink>
      </div>
      <Drawing slug={industry} />
    </div>
  );
  return (
    <Industry slug={industry} header={header}>
      <Section title="What it looks for">
        <dl className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
          {problems.map((problem) => (
            <div key={problem.name} className="border-t py-2">
              <dt className="text-base font-medium">{problem.name}</dt>
              <dd className="text-dense text-secondary">{problem.plain}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </Industry>
  );
}
