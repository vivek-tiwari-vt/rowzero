import { Pause, Play } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { ChanceBar } from "@/components/data/ChanceBar";
import { Standouts } from "@/components/data/Standouts";
import { StatusWord } from "@/components/data/StatusWord";
import { NoFigures } from "@/components/site/NoFigures";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { rowName } from "@/lib/labels";
import { bestFix, looksOf, orderTitle } from "@/lib/orders/describe";
import { decidedText } from "@/lib/orders/waiting";

interface Props {
  order: Decision | null;
  context: OrderContext | null;
  /** The station of the path the order stands on; each part of the card appears at its own. */
  station: number;
  walks: boolean;
  isPaused: boolean;
  onToggle: () => void;
  failed: boolean;
  /** Why there is no order to show, once everything has loaded. */
  empty: string | null;
  onRetry: () => unknown;
}

/** One part of the card: it holds its height before it appears, so nothing moves. */
function Part({ name, isShown, height, children }: { name: string; isShown: boolean; height: number; children: ReactNode }) {
  return (
    <div className="flex flex-col border-t pt-2">
      <p className="text-micro text-muted">{name}</p>
      <div className={cn("flex min-w-0 flex-col justify-center transition-opacity duration-slow", !isShown && "opacity-0")} style={{ height }}>
        {children}
      </div>
    </div>
  );
}

/** One real order of the demo shop, being decided. */
export function HeroOrder({ order, context, station, walks, isPaused, onToggle, failed, empty, onRetry }: Props) {
  const ready = order !== null && context !== null;
  const looks = ready ? looksOf(context.words, order, context.safe) : null;
  const best = ready ? bestFix(context.words, order) : null;
  const why = ready ? decidedText(order.decided_by, order.execution_status) : "";
  return (
    <Card className="on-panel gap-3 text-primary">
      <div className="flex min-h-control items-start justify-between gap-2">
        <div key={order?.id} className="min-w-0 flex-1">
          {empty ? (
            <p className="text-base">{empty}</p>
          ) : ready ? (
            <>
              <p className="break-words text-title font-semibold">{orderTitle(context.words, order, context.columns, context.levers.map((lever) => lever.column))}</p>
              <p className="text-micro text-muted" title={order.external_row_id}>
                {rowName(context.words, order.external_row_id)}, decided {order.created_at.slice(11, 16)} UTC
              </p>
            </>
          ) : failed ? (
            <NoFigures onRetry={onRetry} />
          ) : (
            <>
              <noscript>
                <p className="text-dense text-secondary">A live order is shown here when JavaScript is on.</p>
              </noscript>
              <Skeleton className="needs-script h-control" />
            </>
          )}
        </div>
        {walks ? <Button className="-mr-2 max-md:min-w-touch" icon={isPaused ? Play : Pause} aria-label={isPaused ? "Play the walk through the steps" : "Pause the walk through the steps"} onClick={onToggle} /> : null}
      </div>
      {/* New elements for each order, so the next one's values never show while the last one's fade out. */}
      {empty ? null : (
        <Fragment key={order?.id}>
          <Part name="How likely it is to go wrong" isShown={ready && station >= 1} height={40}>
            {looks && context ? looks.fine ? <span className="text-dense">Looks fine</span> : <ChanceBar name={looks.problem} share={looks.share} color={context.colorOf(looks.key)} /> : null}
          </Part>
          <Part name="What stands out" isShown={ready && station >= 1} height={38}>
            {ready ? <Standouts row={order.masked_payload} context={context} /> : null}
          </Part>
          <Part name="The best fix, and what it is worth" isShown={ready && station >= 2} height={46}>
            {best ? (
              <span className="flex justify-between gap-3 text-base">
                <span className="line-clamp-2 min-w-0 break-words" title={best.name}>
                  {best.name}
                </span>
                <span className="num shrink-0 font-semibold">{best.worth}</span>
              </span>
            ) : ready ? (
              <span className="text-dense">No fix is worth its cost</span>
            ) : null}
          </Part>
          <Part name="What was decided" isShown={ready && station >= 3} height={44}>
            {ready ? (
              <span className="flex flex-col items-start">
                <StatusWord words={context.words} status={order.execution_status} />
                {why ? (
                  <span className="w-full truncate text-dense text-secondary" title={why}>
                    {why}
                  </span>
                ) : null}
              </span>
            ) : null}
          </Part>
        </Fragment>
      )}
      <p className="text-micro text-muted">{empty ? "Demo shop, made-up data" : "Demo shop, made-up order"}</p>
    </Card>
  );
}
