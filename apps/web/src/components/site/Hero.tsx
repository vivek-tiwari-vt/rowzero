"use client";

import type { FocusEvent, PointerEvent } from "react";
import { StepPath } from "@/components/charts/StepPath";
import { Band, ON_NAVY } from "@/components/ui/Band";
import { HeroOrder } from "@/components/site/HeroOrder";
import { ButtonLink } from "@/components/ui/Button";
import { useHeroWalk } from "@/hooks/useFront";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { STEPS } from "@/lib/site";

interface Props {
  recent: readonly Decision[];
  context: OrderContext | null;
  failed: boolean;
  onRetry: () => unknown;
}

/** The first screen: what it does, and one order going through it. The path and the card move as one. */
export function Hero({ recent, context, failed, onRetry }: Props) {
  const orders = recent.filter((order) => order.execution_status !== "no_action").slice(0, 8);
  const walk = useHeroWalk(context ? orders : []);
  const order = orders[walk.order] ?? null;
  // Loaded, and no order to walk: the card says so and no station is lit.
  const empty = context && !orders.length ? (recent.length ? "None of the latest orders may go wrong. Run it live to send more through." : "No order has been checked yet. Run it live to send one through.") : null;
  const path = { steps: STEPS, onRail: true, current: walk.walks ? walk.station : null, reached: empty ? -1 : walk.station, orderKey: order?.id };
  // Only the card and the path hold the walk: a pointer resting on the headline must not.
  const holds = {
    onPointerEnter: (event: PointerEvent) => event.pointerType === "mouse" && walk.hold(true),
    onPointerLeave: () => walk.hold(false),
    onFocus: () => walk.hold(true),
    onBlur: (event: FocusEvent) => !event.currentTarget.contains(event.relatedTarget) && walk.hold(false),
  };
  return (
    <Band className="-mt-12 py-8">
      <div ref={walk.ref} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
          <div className="flex flex-col items-start gap-4 lg:col-span-8">
            <h1 className="text-hero font-medium md:text-display">It spots orders about to go wrong, prices each fix, and starts the best one.</h1>
            <p className="text-lede text-rail-quiet">For a shop, a clinic or a factory. You set what it may do alone. For the rest it asks you.</p>
            <noscript>
              <p className="text-dense text-rail-quiet">The live figures on this page need JavaScript.</p>
            </noscript>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/watch" variant="primary">
                Run it live
              </ButtonLink>
              <ButtonLink href="/app" className={ON_NAVY}>
                Open the app
              </ButtonLink>
            </div>
          </div>
          <div className="flex flex-col gap-2 lg:col-span-4" {...holds}>
            <div className="md:hidden">
              <StepPath {...path} show="picture" />
            </div>
            <HeroOrder order={order} context={context} station={walk.station} walks={walk.walks} isPaused={walk.isPaused} onToggle={walk.toggle} failed={failed} empty={empty} onRetry={onRetry} />
          </div>
        </div>
        <div className="hidden md:block" {...holds}>
          <StepPath {...path} />
        </div>
        <div className="md:hidden" {...holds}>
          <StepPath {...path} show="words" />
        </div>
      </div>
    </Band>
  );
}
