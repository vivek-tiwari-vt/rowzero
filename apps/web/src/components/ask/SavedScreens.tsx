"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import type { useScreens } from "@/hooks/useScreens";

interface Props {
  saved: ReturnType<typeof useScreens>;
  /** Why this role may not delete, or null. */
  why: string | null;
  hrefOf: (key: string) => string;
}

export function SavedScreens({ saved, why, hrefOf }: Props) {
  const { screens, error, reload, remove } = saved;
  const [asked, setAsked] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The row's button goes with its row, so focus moves to the list's name.
  const drop = (id: string) => void remove.run(id).then((done) => done !== null && heading.current?.focus());
  return (
    <Section title="Saved screens" headingRef={heading} line={why ?? "Seen only by who saved them. They show today's figures."}>
      {error && !screens ? <LoadError error={error} onRetry={reload} /> : null}
      {!screens && !error ? <Skeleton className="h-row" /> : null}
      {screens && !screens.length ? <p className="text-base text-secondary">None yet. Open a ready-made screen or build a chart, then save it.</p> : null}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {screens?.length ? (
        <ul>
          {screens.map((screen) => (
            <li key={screen.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b py-2 last:border-b-0">
              <span className="min-w-0 flex-1">
                <Link href={hrefOf(screen.id)} className="hit break-words text-base font-medium text-accent-text hover:underline">
                  {screen.title}
                </Link>
                {screen.question === screen.title ? null : <span className="block break-words text-dense text-muted">{screen.question}</span>}
              </span>
              <Button
                variant={asked === screen.id ? "outline-warn" : "danger"}
                disabled={why !== null}
                pending={remove.pending && asked === screen.id}
                onBlur={() => setAsked(null)}
                onClick={() => (asked === screen.id ? drop(screen.id) : setAsked(screen.id))}
              >
                {asked === screen.id ? "Delete for good" : "Delete"}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}
