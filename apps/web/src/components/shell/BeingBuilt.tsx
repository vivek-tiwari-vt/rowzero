"use client";

import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { pageAt, pageName, withBusiness } from "@/lib/pages";
import { useWorkspace } from "@/state/workspace";
import { PageHeader } from "./PageHeader";
import { useWords } from "./useWords";

/** A page without its screen yet. */
export function BeingBuilt({ path }: { path: string }) {
  const page = pageAt(path);
  const { activeSlug } = useWorkspace();
  const { noun } = useWords();
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-8 p-4 md:p-8">
      <PageHeader title={pageName(page, noun.many)} question={page.question} />
      <EmptyState
        message="This page is being built."
        action={
          page.old ? (
            <Link href={withBusiness(page.old, activeSlug)} className="text-base text-accent-text underline">
              Open the screen that does this today
            </Link>
          ) : null
        }
      />
    </div>
  );
}
