import type { ReactNode } from "react";

/** A page's one heading: its name with its actions on the same line, then the question it answers. */
export function PageHeader({ title, question, actions }: { title: ReactNode; question: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-4">
      <h1 className="min-w-0 break-words text-hero font-medium text-primary lg:flex-auto">{title}</h1>
      <div className="lg:order-last lg:w-full">
        <p className="max-w-prose text-lede text-secondary">{question}</p>
      </div>
      {actions ? <div className="flex items-center gap-2 max-lg:mt-2">{actions}</div> : null}
    </header>
  );
}
