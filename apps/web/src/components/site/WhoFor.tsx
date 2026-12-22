"use client";

import Link from "next/link";
import { Drawing } from "@/components/site/Drawing";
import { Card } from "@/components/ui/Card";
import { Section } from "@/components/ui/Section";
import { useShops } from "@/hooks/useFront";
import { usd } from "@/lib/format";
import { wordsFor } from "@/lib/labels";
import { INDUSTRY_SLUGS, LOOKS_FOR } from "@/lib/site";

/** Six made-up businesses, each with its own drawing, what it looks for and one figure of now. */
export function WhoFor() {
  const shops = useShops();
  return (
    <div id="who">
      <Section title="Who it is for" line="Six made-up businesses you can try.">
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {INDUSTRY_SLUGS.map((slug) => {
            const words = wordsFor(slug);
            const shop = shops.data?.[slug];
            return (
              <li key={slug} className="min-w-0">
                <Link href={`/for/${slug}`} className="block h-full rounded-lg">
                  <Card className="h-full gap-2 hover:border-strong">
                    <Drawing slug={slug} />
                    <h3 className="text-title font-semibold">{words.business}</h3>
                    <p className="text-dense text-secondary">{LOOKS_FOR[slug]}</p>
                    {/* The line is held before and without the figure, so no card changes height. */}
                    <p className="num mt-auto min-h-6 text-dense font-medium">
                      {!shop ? "" : shop.orders === 0 ? `No ${words.noun.one} yet` : `${shop.wrong} of ${shop.orders} may go wrong, ${usd(shop.atStake)} at stake`}
                    </p>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}
