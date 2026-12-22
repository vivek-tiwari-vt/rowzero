import type { Metadata } from "next";
import { Article } from "@/components/site/Article";
import { Words } from "@/components/site/Words";
import { wordsFor } from "@/lib/labels";
import { CHARTS, INDUSTRY_SLUGS, siteMetadata, TERMS } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/help");

const GROUPS = [
  { title: "Words", items: TERMS },
  { title: "Charts", line: "Every chart also says this itself, and can be read as a table.", items: Object.values(CHARTS).map((chart) => [chart.name, chart.reads] as const) },
  ...INDUSTRY_SLUGS.map((slug) => {
    const words = wordsFor(slug);
    return { title: `Problems in ${words.business.toLowerCase()}`, items: Object.values(words.problems).filter((problem) => !problem.safe).map((problem) => [problem.name, problem.plain] as const) };
  }),
];

export default function Page() {
  return (
    <Article path="/help">
      <Words groups={GROUPS} />
    </Article>
  );
}
