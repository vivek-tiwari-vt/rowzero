import type { ReactNode } from "react";

/** A titled group inside a step: 8 px inside, the step spaces groups 24 px apart. */
export function Group({ title, note, aside, children }: { title: string; note?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <header className="flex min-h-control items-center justify-between gap-4">
        <h3 className="text-base font-semibold text-primary">{title}</h3>
        {aside}
      </header>
      {note ? <p className="max-w-prose text-dense text-secondary">{note}</p> : null}
      {children}
    </section>
  );
}
