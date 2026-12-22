"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { StatusWord } from "@/components/data/StatusWord";
import { Report } from "@/components/report/Report";
import { Disclosure } from "@/components/ui/Disclosure";
import { Icon } from "@/components/ui/Icon";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { bestFix, orderWhen, troubleLine } from "@/lib/orders/describe";
import { decidedText } from "@/lib/orders/waiting";
import { withBusiness } from "@/lib/pages";
import { AllValues } from "./AllValues";
import { ChangePart } from "./ChangePart";
import { FixesPart } from "./FixesPart";
import { Lookup } from "./Lookup";
import { StepsPart } from "./StepsPart";
import { WhyPart } from "./WhyPart";

const PARTS = ["Why", "What happened here?", "Change a value", "Fixes compared", "Step by step", "All values"] as const;
type PartName = (typeof PARTS)[number];

/** One order: what it is, then one part open at a time. */
export function OrderPanel({ order, context }: { order: Decision; context: OrderContext }) {
  const [open, setOpen] = useState<PartName | null>("Why");
  // A part is built when first opened and kept, so it asks the server once and keeps what was changed.
  const [built, setBuilt] = useState<ReadonlySet<PartName>>(new Set(["Why"]));
  const best = bestFix(context.words, order);
  const why = decidedText(order.decided_by, order.execution_status);

  const body = (part: PartName): ReactNode => {
    if (part === "Why") return <WhyPart order={order} context={context} />;
    if (part === "What happened here?")
      return (
        <div className="flex flex-col gap-4">
          <Report order={order} words={context.words} />
          <Lookup decisionId={order.id} />
        </div>
      );
    if (part === "Change a value") return <ChangePart order={order} context={context} />;
    if (part === "Fixes compared") return <FixesPart order={order} context={context} />;
    if (part === "Step by step") return <StepsPart order={order} />;
    return <AllValues order={order} context={context} />;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-dense text-muted" title={order.external_row_id}>
          {orderWhen(context.words, order)}
        </span>
        <StatusWord words={context.words} status={order.execution_status} />
      </div>
      {why ? <p className="text-dense text-secondary">{why}.</p> : null}
      <p className="text-base text-primary">{troubleLine(context.words, order, context.safe)}</p>
      {best ? (
        <p className="flex justify-between gap-2 text-base">
          <span className="min-w-0 break-words text-secondary">{best.name}</span>
          <span className="num shrink-0 font-medium">{best.worth}</span>
        </p>
      ) : null}
      {order.execution_status === "awaiting_approval" ? (
        <Link href={withBusiness(`/app/inbox?order=${order.id}`, order.workspace_slug)} className="lone-link self-start">
          Decide in Needs your OK
        </Link>
      ) : null}
      <div className="flex flex-col border-t">
        {PARTS.map((part) => (
          <div key={part} className="border-b">
            <h3>
              <button
                type="button"
                aria-expanded={open === part}
                onClick={() => {
                  setOpen(open === part ? null : part);
                  setBuilt(new Set(built).add(part));
                }}
                className="flex min-h-touch w-full items-center justify-between gap-2 text-left text-base font-medium"
              >
                {part}
                <Icon as={ChevronRight} className={cn("text-muted transition-transform", open === part && "rotate-90")} />
              </button>
            </h3>
            <Disclosure open={open === part}>{built.has(part) ? <div className="pb-4 pt-3">{body(part)}</div> : null}</Disclosure>
          </div>
        ))}
      </div>
    </div>
  );
}
