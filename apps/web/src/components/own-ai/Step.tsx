"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";

interface Props {
  title: string;
  answer: string;
  /** Said under the name while open, when the content says the answer itself. */
  openLine?: string;
  isDone: boolean;
  /** Kept in sight while folded. */
  folded?: ReactNode;
  children?: ReactNode;
}

/** One question of the path. A finished one folds to a line that says its answer. */
export function Step({ title, answer, openLine = answer, isDone, folded, children }: Props) {
  // Folding is decided when the step first appears and after that by a press: a live change never closes it.
  const [isOpen, setOpen] = useState(!isDone);
  if (!isDone && !isOpen) setOpen(true);
  return (
    <Section
      title={title}
      line={isOpen ? openLine : answer}
      actions={
        isDone && children ? (
          <Button variant="ghost" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"}: ${title}`} onClick={() => setOpen(!isOpen)}>
            {isOpen ? "Hide" : "Show"}
          </Button>
        ) : null
      }
    >
      {isOpen ? children : folded}
    </Section>
  );
}
