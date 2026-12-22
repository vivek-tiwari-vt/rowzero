"use client";

import { EmptyState } from "@/components/ui/EmptyState";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { pageAt, pageName } from "@/lib/pages";
import { useWords } from "./useWords";

/** A page without its screen yet. */
export function BeingBuilt({ path }: { path: string }) {
  const page = pageAt(path);
  const { noun } = useWords();
  return (
    <PageColumn>
      <PageHeader title={pageName(page, noun.many)} question={page.question} />
      <EmptyState message="This page is being built." />
    </PageColumn>
  );
}
