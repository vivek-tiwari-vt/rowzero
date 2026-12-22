"use client";

import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { pageAt, pageName, withBusiness } from "@/lib/pages";
import { useWorkspace } from "@/state/workspace";
import { useWords } from "./useWords";

/** A page without its screen yet. */
export function BeingBuilt({ path }: { path: string }) {
  const page = pageAt(path);
  const { activeSlug } = useWorkspace();
  const { noun } = useWords();
  return (
    <PageColumn>
      <PageHeader title={pageName(page, noun.many)} question={page.question} />
      <EmptyState
        message="This page is being built."
        action={
          page.old ? (
            <Link href={withBusiness(page.old, activeSlug)} className="lone-link text-base">
              Open the screen that does this today
            </Link>
          ) : null
        }
      />
    </PageColumn>
  );
}
