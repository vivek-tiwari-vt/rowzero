import type { Metadata } from "next";
import { StepPath } from "@/components/charts/StepPath";
import { Article } from "@/components/site/Article";
import { ButtonLink } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { siteMetadata, STEPS } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/how-it-works");

const PARTS = [
  ["It arrives", "An order comes in from your table or your shop. Personal details are hidden before it is stored."],
  ["It gets checked", "A model made for tables compares the order with examples whose ending a person has confirmed. It says what may go wrong and how sure it is."],
  ["Fixes get priced", "Each thing that can be changed is tried on the order. A fix's worth is what it is expected to keep safe, less what it costs."],
  ["You approve", "It may only watch, ask you first, or act alone up to a sum you set. No rule or limit starts a fix above $500. One switch stops everything."],
  ["It learns", "When you say what an order really was, it keeps that as an example and sits its final exam again."],
] as const;

export default function Page() {
  return (
    <Article path="/how-it-works">
      <StepPath steps={STEPS} />
      {PARTS.map(([title, line]) => (
        <Section key={title} title={title}>
          <p className="max-w-prose text-base">{line}</p>
        </Section>
      ))}
      <div>
        <ButtonLink href="/watch">Watch one order go through</ButtonLink>
      </div>
    </Article>
  );
}
