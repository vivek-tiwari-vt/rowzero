import type { Metadata } from "next";
import Link from "next/link";
import { BuiltWith } from "@/components/site/BuiltWith";
import { FrontLive } from "@/components/site/FrontLive";
import { Proof } from "@/components/site/Proof";
import { ButtonLink } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { wordsFor } from "@/lib/labels";
import { INDUSTRY_SLUGS, siteMetadata } from "@/lib/site";

export const metadata: Metadata = siteMetadata("/");

export default function Page() {
  return (
    <>
      <div className="flex flex-col items-start gap-4">
        <h1 className="max-w-prose text-hero font-medium md:text-display">It spots orders about to go wrong, prices each fix, and starts the best one.</h1>
        <p className="max-w-prose text-lede text-secondary">For a shop, a clinic or a factory. You set what it may do alone. For the rest it asks you.</p>
        <noscript>
          <p className="text-dense text-muted">The live figures on this page need JavaScript.</p>
        </noscript>
        <ButtonLink href="/watch" variant="primary">
          Run it live
        </ButtonLink>
      </div>
      <FrontLive>
        <div id="who">
          <Section title="Who it is for" line="Six made-up businesses you can try.">
            <ul className="grid grid-cols-1 gap-x-6 md:grid-cols-3">
              {INDUSTRY_SLUGS.map((slug) => (
                <li key={slug} className="border-t">
                  <Link href={`/for/${slug}`} className="lone-link">
                    {wordsFor(slug).business}
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </FrontLive>
      <Proof />
      <BuiltWith />
    </>
  );
}
