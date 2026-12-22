import type { ReactNode } from "react";

/** A page's one heading: its name with its actions on the same line, then the question it answers. */
export function PageHeader({ title, question, actions }: { title: string; question: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="min-w-0 break-words text-hero font-medium text-primary">{title}</h1>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
      <p className="max-w-prose text-lede text-secondary">{question}</p>
    </header>
  );
}
