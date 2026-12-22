import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { useNews } from "@/hooks/useNews";
import type { NewsFind } from "@/lib/api/types";
import { withBusiness } from "@/lib/pages";
import { FindQuote } from "./FindQuote";

interface Props {
  find: NewsFind;
  problem: string;
  slug: string;
  may: boolean;
  answer: ReturnType<typeof useNews>["answer"];
}

/** One found page and the rule it offers. */
export function FindCard({ find, problem, slug, may, answer }: Props) {
  const [ref, focusSoon] = useFocusSoon<HTMLDivElement>();
  const press = (how: "accept" | "refuse") => {
    if (answer.pending) return;
    // The buttons go once answered, so the reader is moved to where the answer is said. A failure leaves them be.
    void answer.run(find.id, how).then((done) => done !== null && focusSoon('[role="status"]'));
  };
  return (
    <Card>
      <h3 className="break-words text-base font-semibold">{problem}</h3>
      <FindQuote find={find} />
      <div ref={ref} className="mt-auto flex flex-col gap-2">
        {find.answer === "open" ? (
          <>
            <p className="break-words text-dense text-secondary">Ask a person about every “{problem}”.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="quiet" aria-label={`Add this rule: ${problem}`} disabled={!may} aria-disabled={answer.pending || undefined} onClick={() => press("accept")}>
                Add this rule
              </Button>
              <Button aria-label={`No: ${problem}`} disabled={!may} aria-disabled={answer.pending || undefined} onClick={() => press("refuse")}>
                No
              </Button>
            </div>
          </>
        ) : null}
        <p role="status" tabIndex={-1} className="text-dense text-secondary empty:sr-only">
          {find.answer === "accepted" ? (
            <>
              Added as the first rule.{" "}
              <Link href={withBusiness("/app/automations", slug)} className="hit text-accent-text hover:underline">
                See it in Automations
              </Link>
            </>
          ) : find.answer === "refused" ? (
            "Not added."
          ) : null}
        </p>
      </div>
    </Card>
  );
}
