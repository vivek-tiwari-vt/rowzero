import type { ReactNode } from "react";

/** A page's one heading: its name, the question it answers, and at most one button. */
export function PageHeader({ title, question, action }: { title: string; question: string; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-hero font-medium text-primary">{title}</h1>
        <p className="max-w-prose text-base text-secondary">{question}</p>
      </div>
      {action}
    </header>
  );
}
