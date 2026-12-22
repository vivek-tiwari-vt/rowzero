import type { ReactNode } from "react";
import { Band } from "@/components/ui/Band";
import { sitePage } from "@/lib/site";

/** The page's name and the path on navy; `children` is the path as it stands now. */
export function WatchBand({ children }: { children: ReactNode }) {
  const page = sitePage("/watch");
  return (
    <Band className="-mt-12 py-2 md:py-4">
      <h1 className="text-title font-semibold md:text-hero">{page.name}</h1>
      <p className="sr-only text-rail-quiet md:not-sr-only">{page.description} The orders here are made up; the decisions are made live.</p>
      <div className="mx-auto w-full max-w-narrow pt-2">{children}</div>
    </Band>
  );
}
