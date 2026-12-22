import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { sitePage } from "@/lib/site";

/** A public page of words: its name, its one line, then its sections. */
export function Article({ path, children }: { path: string; children: ReactNode }) {
  const page = sitePage(path);
  return (
    <div className="flex flex-col gap-12">
      <PageHeader title={page.name} question={page.description} />
      {children}
    </div>
  );
}
