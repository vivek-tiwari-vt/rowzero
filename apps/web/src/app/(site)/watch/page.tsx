import type { Metadata } from "next";
import { Suspense } from "react";
import { StepPath } from "@/components/charts/StepPath";
import { WatchBand } from "@/components/watch/WatchBand";
import { WatchScreen } from "@/components/watch/WatchScreen";
import { siteMetadata, STEPS } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/watch");

export default function Page() {
  return (
    <Suspense
      fallback={
        <>
          <WatchBand>
            <StepPath steps={STEPS} onRail slim reached={4} />
          </WatchBand>
          <div className="-mt-12">
            <noscript>
              <p className="text-base text-secondary">This page needs JavaScript. The five steps are described under How it works.</p>
            </noscript>
            <p className="needs-script text-base text-secondary">Loading the demo shop.</p>
          </div>
        </>
      }
    >
      <WatchScreen />
    </Suspense>
  );
}
