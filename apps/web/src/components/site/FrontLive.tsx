"use client";

import type { ReactNode } from "react";
import { Band } from "@/components/ui/Band";
import { Builds } from "@/components/site/Builds";
import { Hero } from "@/components/site/Hero";
import { NoFigures } from "@/components/site/NoFigures";
import { WhatHappened } from "@/components/site/WhatHappened";
import { WhoFor } from "@/components/site/WhoFor";
import { ButtonLink } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { useShowcase, useShowcaseContext } from "@/hooks/useFront";

const SLUG = "fintech_checkout";

/** The front page. The demo shop is loaded once, here; `children` follow what it builds. */
export function FrontLive({ children }: { children: ReactNode }) {
  const showcase = useShowcase(SLUG);
  const { detail, insights } = showcase.data ?? { detail: null, insights: null };
  const context = useShowcaseContext(SLUG, showcase.data);
  const failed = showcase.data === null && showcase.error !== null;

  return (
    <>
      <Hero recent={detail?.recent_decisions ?? []} context={context} failed={failed} onRetry={showcase.reload} />
      <div className="mt-6 flex flex-col [&>*+*]:mt-24">
        {failed ? (
          <Section title="What happened so far">
            <NoFigures onRetry={showcase.reload} />
          </Section>
        ) : (
          <WhatHappened slug={SLUG} loaded={showcase.data !== null} insights={insights} recent={detail?.recent_decisions} kpis={detail?.kpis} context={context} />
        )}
        <WhoFor />
        <Builds slug={SLUG} />
        {children}
      </div>
      <Band className="-mb-12 mt-6 py-18">
        <div className="flex flex-col items-center gap-4 text-center">
          <p className="text-hero font-medium">Give it an order and watch.</p>
          <ButtonLink href="/watch" variant="primary">
            Run it live
          </ButtonLink>
        </div>
      </Band>
    </>
  );
}
