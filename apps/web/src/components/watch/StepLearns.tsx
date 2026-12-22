"use client";

import { useRef, useState } from "react";
import { Correction } from "@/components/data/Correction";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useFocusBack } from "@/hooks/useFocusBack";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { useDecide } from "@/hooks/useWatch";
import type { Decision } from "@/lib/api/types";
import { problemOf } from "@/lib/labels";
import { looksOf } from "@/lib/orders/describe";
import { Sent } from "./Sent";

interface Props {
  order: Decision;
  context: OrderContext;
  teach: ReturnType<typeof useDecide>["teach"];
}

/** What was sent and how it went, then the one question it learns from. */
export function StepLearns({ order, context, teach }: Props) {
  const looks = looksOf(context.words, order, context.safe);
  const wasSent = order.execution_status === "approved" || order.execution_status === "auto_executed";
  const [isTeaching, setIsTeaching] = useState(false);
  const form = useFocusOnOpen<HTMLDivElement>(isTeaching);
  const opener = useRef<HTMLSpanElement>(null);
  useFocusBack(opener, isTeaching);
  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-2">
        <h3 className="text-base font-semibold">What was sent</h3>
        {wasSent ? <Sent order={order} /> : <p className="text-base">Nothing was sent.</p>}
      </Card>
      <div className="flex flex-col gap-2">
        <h3 className="text-base font-semibold">Was it right?</h3>
        {teach.data ? (
          <p role="status" className="text-base">
            Saved as an example of “{problemOf(context.words, teach.data).name}”.
          </p>
        ) : isTeaching ? (
          <div ref={form}>
            <Correction context={context} pending={teach.pending} onSubmit={(label) => void teach.run(label)} onCancel={() => setIsTeaching(false)} />
          </div>
        ) : (
          <>
            <p className="text-dense text-secondary">{looks.fine ? "It said this one looked fine." : `It said: ${looks.problem}.`} Your answer is kept as an example.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="quiet" pending={teach.pending} onClick={() => void teach.run(looks.fine ? order.predicted_class : looks.key)}>
                Yes, it was
              </Button>
              <span ref={opener}>
                <Button onClick={() => setIsTeaching(true)}>No, say what it was</Button>
              </span>
            </div>
          </>
        )}
        {teach.error ? <ErrorNote error={teach.error} /> : null}
      </div>
    </div>
  );
}
