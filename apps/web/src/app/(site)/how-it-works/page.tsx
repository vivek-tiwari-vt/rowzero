import type { Metadata } from "next";
import { StepPath } from "@/components/charts/StepPath";
import { Article } from "@/components/site/Article";
import { HowSteps } from "@/components/site/HowSteps";
import { ButtonLink } from "@/components/ui/Button";
import { siteMetadata, STEPS } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/how-it-works");

export default function Page() {
  return (
    <Article path="/how-it-works">
      <StepPath steps={STEPS} show="picture" />
      <HowSteps />
      <div>
        <ButtonLink href="/watch">Watch one order go through</ButtonLink>
      </div>
    </Article>
  );
}
