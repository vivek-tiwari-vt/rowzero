"use client";

import { FindQuote } from "@/components/data/FindQuote";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useLookup } from "@/hooks/useNews";
import type { Lookup as Answer } from "@/lib/api/types";
import { dayTime } from "@/lib/when";
import { useAccount } from "@/state/account";

const SAID: Record<Answer["state"], (answer: Answer) => string> = {
  searched: (answer) => (answer.finds.length ? "Searched just now." : "No official page about this problem was found."),
  stored: (answer) => `From the search of ${answer.searched_at ? dayTime(answer.searched_at) : "the last day"}.${answer.finds.length ? "" : " It found no official page."}`,
  no_topic: () => "There is nothing to search for this kind of problem.",
  needs_key: () => "Web research is not connected.",
  failed: () => "The search did not work. Try again later.",
};

/** Official pages about this order's problem, searched only when somebody asks. */
export function Lookup({ decisionId }: { decisionId: string }) {
  const { data: me } = useAccount();
  const look = useLookup();
  if (!me) return null;
  const may = me.can.includes("approve");
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <div>
        <Button variant="quiet" className="h-auto min-h-control whitespace-normal py-2" disabled={!may} pending={look.pending} onClick={() => void look.run(decisionId)}>
          Look for official pages about this problem
        </Button>
      </div>
      {may ? null : <p className="text-dense text-muted">Your role cannot look for pages.</p>}
      {look.error ? <ErrorNote error={look.error} /> : null}
      {look.data ? (
        <>
          <p role="status" className="text-dense text-secondary">
            {SAID[look.data.state](look.data)}
          </p>
          {look.data.finds.map((find) => (
            <FindQuote key={find.id} find={find} />
          ))}
        </>
      ) : null}
    </div>
  );
}
