import { useId, type ReactNode, type Ref } from "react";

interface Props {
  title: string;
  /** One line saying what it is for. */
  line?: string;
  actions?: ReactNode;
  children: ReactNode;
  /** For a screen that moves focus to the name, as a step-by-step one does. */
  headingRef?: Ref<HTMLHeadingElement>;
}

/** A named part of a page: name, one line, content. */
export function Section({ title, line, actions, children, headingRef }: Props) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="break-words text-title font-semibold text-primary">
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
