import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Industry } from "@/components/site/Industry";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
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
  return (
    <>
      <div className="flex flex-col items-start gap-4">
        <PageHeader title={words.business} question={`It checks every ${words.noun.one} and asks: will this go well?`} />
        <p className="max-w-prose text-base text-secondary">{`Going well means: ${words.goesWell}.`}</p>
        <ButtonLink href={`/app?ws=${industry}`} variant="primary">
          Try it
        </ButtonLink>
      </div>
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
      <Industry slug={industry} />
    </>
  );
}
