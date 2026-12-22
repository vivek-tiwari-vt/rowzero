import Link from "next/link";
import type { ReactNode } from "react";
import { wordsFor } from "@/lib/labels";
import { INDUSTRY_SLUGS, SITE_PAGES } from "@/lib/site";
import { SiteHeader } from "./SiteHeader";

const link = "flex min-h-control items-center text-dense text-secondary hover:text-primary";

/** The frame of the public pages: header, a column of at most 1120 px, and a footer with every page. */
export function SiteFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-site flex-1 flex-col gap-18 px-4 py-12">{children}</main>
      <footer className="border-t">
        <div className="mx-auto grid w-full max-w-site grid-cols-2 gap-6 px-4 py-8 md:grid-cols-3">
          <nav aria-label="Pages">
            {SITE_PAGES.map((page) => (
              <Link key={page.path} href={page.path} className={link}>
                {page.name}
              </Link>
            ))}
          </nav>
          <nav aria-label="Who it is for">
            {INDUSTRY_SLUGS.map((slug) => (
              <Link key={slug} href={`/for/${slug}`} className={link}>
                {wordsFor(slug).business}
              </Link>
            ))}
          </nav>
          <nav aria-label="The app">
            <Link href="/app" className={link}>
              Open the app
            </Link>
            <Link href="/signin" className={link}>
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
