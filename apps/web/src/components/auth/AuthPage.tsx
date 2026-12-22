import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "@/components/shell/Mark";
import { Card } from "@/components/ui/Card";

/**
 * A narrow column a little above the middle, shared by signing in, signing up and joining: the form on a tile. It hangs
 * from the top, so a message or a loaded form only moves what is below it; on a short window the top space gives way.
 */
export function AuthPage({ title, lead, children, after }: { title: string; lead: string; children: ReactNode; after?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-form flex-col gap-6 px-4 pb-18 pt-8">
      <div aria-hidden className="max-h-18 flex-1" />
      <Link href="/" className="inline-flex min-h-control items-center gap-2 self-start text-title font-semibold text-primary">
        <Mark />
        RowZero
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="break-words text-hero font-medium text-primary">{title}</h1>
        <p className="text-base text-secondary">{lead}</p>
      </div>
      <Card>{children}</Card>
      {after}
    </main>
  );
}
