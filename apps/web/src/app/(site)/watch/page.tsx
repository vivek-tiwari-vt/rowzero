import type { Metadata } from "next";
import { Suspense } from "react";
import { StepPath } from "@/components/charts/StepPath";
import { PageHeader } from "@/components/ui/PageHeader";
import { WatchScreen } from "@/components/watch/WatchScreen";
import { siteMetadata, sitePage, STEPS } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/watch");

export default function Page() {
  const page = sitePage("/watch");
  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-2">
        <PageHeader title={page.name} question={page.description} />
        <p className="max-w-prose text-base">The orders here are made up; the decisions are made live.</p>
      </div>
      <noscript>
        <p className="text-base text-secondary">This page needs JavaScript. The five steps are described under How it works.</p>
      </noscript>
      <div className="needs-script">
        <Suspense
          fallback={
            <div className="flex flex-col gap-12">
              <StepPath steps={STEPS} />
              <p className="text-base text-secondary">Loading the demo shop.</p>
            </div>
          }
        >
          <WatchScreen />
        </Suspense>
      </div>
    </div>
  );
}
