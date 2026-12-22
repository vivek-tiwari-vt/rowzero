import type { Metadata } from "next";
import { Article } from "@/components/site/Article";
import { Section } from "@/components/ui/Section";
import { CHANGES, siteMetadata } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/changes");

export default function Page() {
  return (
    <Article path="/changes">
      {CHANGES.map(({ date, lines }) => (
        <Section key={date} title={date}>
          <ul className="flex max-w-prose flex-col gap-1 text-base">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Section>
      ))}
    </Article>
  );
}
