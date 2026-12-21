import type { ReactNode } from "react";

/** A titled group inside the inspector or rail: 8 px inside, the caller spaces groups 24 px apart. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <header className="flex min-h-control items-center justify-between gap-4">
        <h3 className="text-base font-semibold text-primary">{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}
