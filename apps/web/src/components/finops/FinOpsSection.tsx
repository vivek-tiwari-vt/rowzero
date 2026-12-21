import type { ReactNode } from "react";

/** A settings-style row: title and one sentence on the left, content on the right; stacked below 1024 px. */
export function FinOpsSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4 border-b pb-8 last:border-b-0 last:pb-0 min-[1024px]:flex-row min-[1024px]:gap-8">
      <header className="flex w-menu shrink-0 flex-col gap-1">
        <h2 className="text-title font-semibold text-primary">{title}</h2>
        <p className="text-base text-secondary">{description}</p>
      </header>
      <div className="flex min-w-0 max-w-prose flex-1 flex-col gap-3">{children}</div>
    </section>
  );
}
