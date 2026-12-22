import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { OwnAiCreate } from "@/lib/api/types";
import { EXAMPLES } from "@/lib/own-ai/examples";

/** A finished form to look at, and to copy into the form beside it. */
export function StartExample({ kind, onUse }: { kind: OwnAiCreate["kind"]; onUse: () => void }) {
  const example = EXAMPLES[kind];
  return (
    <Card>
      <div className="flex flex-col gap-1">
        <h3 className="text-title font-semibold">For example: {example.name}</h3>
        <p className="text-base text-secondary">{example.goal}</p>
      </div>
      {example.answers.length ? (
        <ul aria-label="The answers it chooses from" className="flex flex-wrap gap-2">
          {example.answers.map((answer) => (
            <li key={answer} className="rounded-md bg-subtle px-2 text-dense">
              {answer}
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="flex flex-col gap-2 border-t pt-4">
        <div>
          <dt className="text-dense text-secondary">Someone writes</dt>
          <dd className="text-base">{example.message}</dd>
        </div>
        <div>
          <dt className="text-dense text-secondary">It would answer</dt>
          <dd className="text-title font-semibold text-accent-text">{example.reply}</dd>
        </div>
      </dl>
      <Button variant="quiet" className="mt-auto self-start" onClick={onUse}>
        Use this example
      </Button>
    </Card>
  );
}
