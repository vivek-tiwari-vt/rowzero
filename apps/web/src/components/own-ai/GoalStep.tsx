"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Modal } from "@/components/ui/Modal";
import type { OwnActions } from "@/hooks/useOwnAi";
import type { OwnAiOut } from "@/lib/api/types";
import { Step } from "./Step";

interface Props {
  own: OwnAiOut;
  canRemove: boolean;
  why: string | null;
  remove: OwnActions["remove"];
  onRemoved: () => void;
}

export function GoalStep({ own, canRemove, why, remove, onRemoved }: Props) {
  const [asking, setAsking] = useState(false);
  return (
    <Step title="What should it do?" answer={own.kind === "sort" ? `Sort each text into one of ${own.answers.length} answers.` : "Write a short reply to each text."} isDone>
      <div className="flex flex-col items-start gap-3">
        <p className="max-w-prose break-words text-base">{own.goal}</p>
        {own.answers.length ? (
          <ul className="flex flex-wrap gap-2">
            {own.answers.map((answer) => (
              <li key={answer} className="min-w-0 break-words rounded-md bg-subtle px-2 text-dense">
                {answer}
              </li>
            ))}
          </ul>
        ) : (
          <Chip className="bg-subtle text-secondary">No fixed list of answers</Chip>
        )}
        {canRemove ? (
          <>
            <Button variant="danger" disabled={why !== null} onClick={() => setAsking(true)}>
              Remove this AI
            </Button>
            {why ? <p className="text-dense text-secondary">{why}</p> : null}
          </>
        ) : null}
        <Modal open={asking} onClose={() => setAsking(false)} title={`Remove ${own.name}?`}>
          <div className="flex flex-col items-start gap-3">
            <p className="text-base text-secondary">Its examples and models go with it, and its machines are stopped first. This cannot be undone.</p>
            <Button variant="primary" pending={remove.pending} onClick={() => void remove.run().then((gone) => gone && onRemoved())}>
              Remove it for good
            </Button>
            {remove.error ? <p role="alert" className="text-dense text-critical">{remove.error.detail}</p> : null}
          </div>
        </Modal>
      </div>
    </Step>
  );
}
