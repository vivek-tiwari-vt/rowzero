"use client";

import { OrderLine } from "@/components/data/OrderLine";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { useNextOrders } from "@/hooks/useWatch";
import type { PolicyUpdate } from "@/lib/api/types";
import { batchSentence, batchWords } from "@/lib/watch";

const COUNT = 20;

interface Props {
  batch: ReturnType<typeof useNextOrders>;
  context: OrderContext;
  mode: NonNullable<PolicyUpdate["execution_mode"]>;
  onFollow: (id: string) => void;
}

/** The next orders, decided by the same limits, without anyone watching each one. */
export function Next({ batch, context, mode, onFollow }: Props) {
  const words = batchWords(mode, COUNT);
  const isShort = batch.isAsked && !batch.isRunning && batch.next.length < COUNT;
  return (
    <Section title={words.title} line={words.line}>
      <div>
        <Button variant="quiet" pending={batch.isRunning} disabled={batch.isRunning} onClick={batch.run}>
          {words.button}
        </Button>
      </div>
      {batch.isAsked ? (
        <p role="status" className="text-base">
          {batchSentence(batch.next, COUNT)}
        </p>
      ) : null}
      {isShort ? (
        <p className="max-w-prose text-dense text-secondary">
          {batch.isOver ? "There are no more orders in this replay." : `It stopped after ${batch.next.length} of ${COUNT}.${batch.failure ? ` ${batch.failure}` : ""}`}
        </p>
      ) : null}
      <ul>
        {batch.next.map((order) => (
          <li key={order.id} className="border-t">
            <OrderLine order={order} context={context} onOpen={onFollow} />
          </li>
        ))}
      </ul>
    </Section>
  );
}
