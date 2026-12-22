import { useId, type ReactNode } from "react";

interface Props {
  title: string;
  /** One line saying what it is for. */
  line?: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** A named part of a page: name, one line, content. */
export function Section({ title, line, actions, children }: Props) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id={id} className="break-words text-title font-semibold text-primary">
            {title}
          </h2>
          {line ? <p className="max-w-prose text-base text-secondary">{line}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
