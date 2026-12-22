import type { Metadata } from "next";
import { StepPath } from "@/components/charts/StepPath";
import { SiteFrame } from "@/components/site/SiteFrame";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { STEPS } from "@/lib/site";

export const metadata: Metadata = { title: "Page not found", description: "There is no page at this address." };

export default function NotFound() {
  return (
    <SiteFrame>
      <div className="flex flex-col items-start gap-4">
        <PageHeader title="Page not found" question="There is no page at this address." />
        <div className="w-full">
          <StepPath steps={STEPS} show="picture" missing={2} />
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/">Go to the front page</ButtonLink>
          <ButtonLink href="/watch">Watch it work</ButtonLink>
          <ButtonLink href="/app">Open the app</ButtonLink>
        </div>
      </div>
    </SiteFrame>
  );
}
