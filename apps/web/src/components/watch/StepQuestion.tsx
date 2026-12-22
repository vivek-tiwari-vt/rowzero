"use client";

import { ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { Correction } from "@/components/data/Correction";
import { Messages } from "@/components/data/Messages";
import { StatusWord } from "@/components/data/StatusWord";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Icon } from "@/components/ui/Icon";
import { useFocusBack } from "@/hooks/useFocusBack";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useMessages } from "@/hooks/useOrderDetails";
import type { useDecide } from "@/hooks/useWatch";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { usdDelta } from "@/lib/format";
import { refusal } from "@/lib/roles";
import { waits } from "@/lib/orders/queue";
import { approveLabel, costLine, decidedText } from "@/lib/orders/waiting";
import { outgoing } from "@/lib/watch";
import { useAccount } from "@/state/account";

interface Props {
  order: Decision;
  context: OrderContext;
  answer: ReturnType<typeof useDecide>["answer"];
  /** Turned down, with what it really was when the visitor said. */
  onDecline: (label: string) => void;
}

/** What would be sent, in one line that opens to the exact words. */
function WillSend({ decisionId }: { decisionId: string }) {
  const messages = useMessages(decisionId);
  const [isOpen, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className="inline-flex min-h-control items-center gap-1 rounded-sm text-left text-dense text-secondary hover:text-primary" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <Icon as={ChevronRight} className={cn("shrink-0 transition-transform", isOpen && "rotate-90")} />
        {messages.data ? outgoing(messages.data) : "What will be sent"}
      </button>
      <Disclosure open={isOpen}>{isOpen ? <Messages decisionId={decisionId} /> : null}</Disclosure>
    </div>
  );
}

/** The fourth step: the question alone and large, with both answers and what each does. */
export function StepQuestion({ order, context, answer, onDecline }: Props) {
  const { words } = context;
  const fix = order.recommended_action;
  const { data: me } = useAccount();
  const refused = refusal(me, "approve");
  const why = decidedText(order.decided_by, order.execution_status);
  const costs = fix ? costLine(fix) : null;
  const [isDeclining, setIsDeclining] = useState(false);
  const form = useFocusOnOpen<HTMLDivElement>(isDeclining);
  const opener = useRef<HTMLSpanElement>(null);
  useFocusBack(opener, isDeclining);

  if (!waits(order)) {
    return (
      <div className="flex flex-col items-start gap-3">
        <StatusWord words={words} status={order.execution_status} />
        {why ? <p className="text-base">{why}.</p> : null}
        {fix ? (
          <p className="text-base text-secondary">
            The fix was expected to be worth {usdDelta(fix.delta_ev_usd)}.
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {why || costs ? <p className="max-w-prose text-base text-secondary">{`${why ? `${why}. ` : ""}${costs ?? ""}`}</p> : null}
      {isDeclining ? (
        <div ref={form}>
          <Correction context={context} decline pending={answer.pending} onSubmit={onDecline} onCancel={() => setIsDeclining(false)} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex flex-col items-start gap-2 border-t border-strong pt-3">
            <Button variant="primary" pending={answer.pending} disabled={refused !== null || !fix} onClick={() => void answer.run(true)}>
              {approveLabel(fix?.direct_cost_usd ?? 0)}
            </Button>
            <p className="text-dense text-secondary">{fix ? `The fix starts. It is expected to be worth ${usdDelta(fix.delta_ev_usd)}.` : "There is no fix to start."}</p>
          </div>
          <div className="flex flex-col items-start gap-2 border-t border-strong pt-3">
            <span ref={opener}>
              <Button variant="quiet" disabled={refused !== null || answer.pending} onClick={() => setIsDeclining(true)}>
                No, decline it
              </Button>
            </span>
            <p className="text-dense text-secondary">Nothing is sent, and the {words.noun.one} goes on as it came.</p>
          </div>
        </div>
      )}
      {refused ? <p className="text-dense text-secondary">{refused}</p> : null}
      {answer.error ? <ErrorNote error={answer.error} /> : null}
      {fix ? <WillSend decisionId={order.id} /> : null}
    </div>
  );
}
