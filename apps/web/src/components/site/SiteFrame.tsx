import Link from "next/link";
import type { ReactNode } from "react";
import { wordsFor } from "@/lib/labels";
import { INDUSTRY_SLUGS, SITE_PAGES } from "@/lib/site";
import { SiteHeader } from "./SiteHeader";

const link = "flex min-h-row items-center text-dense text-secondary hover:text-primary max-md:min-h-control";

const pages = (...paths: string[]) => paths.map((path) => [path, SITE_PAGES.find((page) => page.path === path)!.name] as const);
const COLUMNS = [
  { title: "Look", links: pages("/", "/watch", "/how-it-works", "/changes") },
  { title: "Businesses", links: INDUSTRY_SLUGS.map((slug) => [`/for/${slug}`, wordsFor(slug).business] as const) },
  { title: "Learn", links: pages("/help", "/status", "/privacy", "/developers") },
  { title: "App", links: [["/app", "Open the app"], ["/signin", "Sign in"]] as const },
];

/** The frame of the public pages: header, a column of at most 1120 px (navy bands run wider), and a footer with every page. */
export function SiteFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      {/* A whole window tall while a page still loads, so the footer never jumps. */}
      <main className="site-main flex min-h-dvh flex-1 flex-col gap-18 py-12">{children}</main>
      <footer className="border-t">
        <div className="mx-auto grid w-full max-w-site grid-cols-2 gap-6 px-4 py-8 md:grid-cols-4">
          {COLUMNS.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <p className="pb-1 text-dense font-semibold text-primary">{title}</p>
              {links.map(([href, name]) => (
                <Link key={href} href={href} className={link}>
                  {name}
                </Link>
              ))}
            </nav>
          ))}
        </div>
        <p className="mx-auto w-full max-w-site px-4 pb-6 text-micro text-muted">RowZero is open source under the Apache 2.0 licence.</p>
      </footer>
    </div>
  );
}
