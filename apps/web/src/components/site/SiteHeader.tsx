"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mark } from "@/components/shell/Mark";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { ButtonLink } from "@/components/ui/Button";

const LINKS = [
  { href: "/watch", label: "Watch it work" },
  { href: "/#who", label: "Who it is for" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/status", label: "Is it running?" },
];

const link = "min-h-control items-center text-dense text-secondary hover:text-primary";

export function SiteHeader() {
  const path = usePathname();
  // A page with its own next step keeps this one quiet: one amber button a view.
  const hasOwn = path === "/" || path === "/watch" || path.startsWith("/for/");
  return (
    <header className="border-b bg-panel">
      <div className="mx-auto flex w-full max-w-site flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
        <Link href="/" className="flex min-h-control items-center gap-2 text-title font-semibold">
          <Mark />
          RowZero
        </Link>
        <nav aria-label="Site" className="order-last flex w-full gap-x-3 overflow-x-auto whitespace-nowrap md:order-none md:w-auto md:flex-1 md:gap-x-4">
          {LINKS.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={`flex ${link} aria-[current=page]:text-accent-text`}>
              {label}
            </Link>
          ))}
          <Link href="/signin" className={`hidden md:flex ${link}`}>
            Sign in
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {/* On a phone the links need the whole line, so this one moves up. */}
          <Link href="/signin" className={`flex min-w-touch justify-center md:hidden ${link}`}>
            Sign in
          </Link>
          <ThemeToggle />
          <ButtonLink href="/app" variant={hasOwn ? "quiet" : "primary"}>
            Open the app
          </ButtonLink>
        </div>
      </div>
    </header>
  );
}
