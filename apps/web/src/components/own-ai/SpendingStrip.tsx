"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { SpendBar } from "@/components/charts/SpendBar";
import { Button } from "@/components/ui/Button";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { Paid } from "@/hooks/useOwnAi";
import type { Me } from "@/lib/api/types";
import { money, spentMoney } from "@/lib/own-ai/cost";
import { GPUS } from "@/lib/own-ai/words";
import { refusal } from "@/lib/roles";

/** What is paid for, on top whenever a machine exists. */
export function SpendingStrip({ me, paid: { spending, stop } }: { me: Me | null; paid: Paid }) {
  const [strip, focusSoon] = useFocusSoon<HTMLDivElement>();
  if (!spending || (!spending.running.length && !spending.past.length)) return null;
  const { spent_usd: spent, limit_usd: limit, running } = spending;
  const setAside = running.reduce((sum, one) => sum + Math.max(0, one.limit_usd - one.spent_usd), 0);
  const why = refusal(me, "spend_money");
  const finding = `Your team has used ${spentMoney(spent)} of the ${money(limit)} limit for graphics cards`;
  return (
    <div ref={strip} tabIndex={-1} className="flex flex-col items-start gap-3">
      <div className="w-full">
        <ChartCard
          height={48}
          empty={limit > 0 ? null : "Renting is switched off."}
          words={{
            finding,
            shows: running.length ? `${running.length} ${running.length === 1 ? "machine is" : "machines are"} running: ${running.map((one) => `${one.own_ai_name} on ${GPUS[one.gpu]}`).join(", ")}. ${money(setAside)} more is set aside for ${running.length === 1 ? "it" : "them"}.` : "No machine is running, so nothing is being paid for now.",
            howToRead: "The bar fills as money is spent. The dark line is the limit the owner set for all rented machines together.",
            source: "Your team's rentals since the start, as this server counted them.",
            table: { head: ["So far", "Limit"], rows: [[spentMoney(spent), money(limit)]] },
          }}
        >
          {() => <SpendBar label="Graphics cards" used={spent} limit={limit} />}
        </ChartCard>
      </div>
      {running.length ? (
        <>
          <Button
            variant="outline-warn"
            pending={stop.pending}
            disabled={why !== null}
            onClick={() => {
              focusSoon();
              void stop.run();
            }}
          >
            Stop everything I pay for
          </Button>
          {why ? <p className="text-dense text-secondary">{why}</p> : null}
        </>
      ) : null}
      {stop.error ? <p role="alert" className="text-dense text-critical">{stop.error.detail}</p> : null}
    </div>
  );
}
