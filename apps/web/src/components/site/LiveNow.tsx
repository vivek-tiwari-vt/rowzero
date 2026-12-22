"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { FULL_HEIGHT, ChartCard } from "@/components/charts/ChartCard";
import { LiveLine } from "@/components/charts/LiveLine";
import { StepPath } from "@/components/charts/StepPath";
import { OrderLine } from "@/components/data/OrderLine";
import { NoFigures } from "@/components/site/NoFigures";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useStable } from "@/hooks/useWatch";
import { useWorkspaceStream } from "@/hooks/useWorkspaceStream";
import type { Decision, WorkspaceKpis } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { usd } from "@/lib/format";
import { stakeFinding, stakePoints } from "@/lib/front";
import { rowName } from "@/lib/labels";
import { orderWhen } from "@/lib/orders/describe";
import { withBusiness } from "@/lib/pages";
import { STEPS } from "@/lib/site";

const SLUG = "fintech_checkout";
/** About the height of one order line, held while it loads. */
const LINE = 160;

interface Props {
  loaded: boolean;
  recent: Decision[] | undefined;
  kpis: WorkspaceKpis | undefined;
  context: OrderContext | null;
  failed: boolean;
  onRetry: () => unknown;
}

/** The path and the live strip. Only this part of the front page listens to the stream, so only it redraws. */
export function LiveNow({ loaded, recent, kpis, context, failed, onRetry }: Props) {
  const router = useRouter();
  const { state } = useWorkspaceStream(SLUG, recent, kpis);
  const isRunning = state.stream?.running ?? false;
  const points = useMemo(() => (context ? stakePoints(state.decisions, (order) => rowName(context.words, order.external_row_id)) : []), [state.decisions, context]);
  const open = useStable((id: string) => router.push(withBusiness(`/app/orders?order=${id}`, SLUG)));

  return (
    <>
      <Section title="The way of one order" line={isRunning ? "Orders are being checked right now." : "Five steps. It stops and asks before anything it may not do alone."}>
        <StepPath steps={STEPS} moving={isRunning ? "all" : null} />
      </Section>

      <Section title="Orders as they are decided" line="Real orders of the demo shop, a made-up business with made-up buyers.">
        {failed ? (
          <NoFigures onRetry={onRetry} />
        ) : (
          <div className="needs-script flex flex-col gap-4">
            <ChartCard
              waiting={loaded ? null : { kind: "line" }}
              empty={loaded && points.length === 0 ? "The line starts with the first order that comes in." : null}
              words={{
                finding: loaded ? stakeFinding(usd(points.at(-1)?.total ?? 0), points.length) : "",
                shows: "Money on orders that may go wrong, added up.",
                howToRead: "Each step to the right is one order; the dot is the newest. It rises when an order may go wrong. Times are UTC.",
                source: "The latest orders of the demo shop.",
                table: { head: ["Order", "Total so far"], rows: points.slice(-40).map((point) => [point.label, usd(point.total)]) },
              }}
            >
              {(size) => <LiveLine points={points} format="usd" names={{ total: "At stake so far", step: "This order" }} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
            </ChartCard>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {context
                ? state.decisions.slice(0, 3).map((order) => (
                    <li key={order.id} className="min-w-0 border-t" style={{ minHeight: LINE }} title={orderWhen(context.words, order)}>
                      <OrderLine order={order} context={context} onOpen={open} />
                    </li>
                  ))
                : [0, 1, 2].map((index) => (
                    <li key={index} className="flex min-w-0 flex-col gap-2 border-t py-3" style={{ minHeight: LINE }}>
                      <Skeleton />
                      <Skeleton />
                      <Skeleton />
                    </li>
                  ))}
            </ul>
          </div>
        )}
      </Section>
    </>
  );
}
