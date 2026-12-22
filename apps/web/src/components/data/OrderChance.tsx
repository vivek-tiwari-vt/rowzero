"use client";

import { motion } from "motion/react";
import { ChartCard } from "@/components/charts/ChartCard";
import { Squares } from "@/components/charts/Squares";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { reading } from "@/lib/labels";
import { reveal } from "@/lib/motion";
import { looksOf } from "@/lib/orders/describe";
import { standOut } from "@/lib/orders/standout";

/** How likely it is to be that problem, in squares; then what stands out, one at a time. */
export function OrderChance({ order, context, isStill }: { order: Decision; context: OrderContext; isStill: boolean }) {
  const looks = looksOf(context.words, order, context.safe);
  const count = Math.round(looks.share * 100);
  const noun = context.words.noun.one;
  const found = standOut(order.masked_payload, context.usual, context.shares);
  return (
    <div className="flex flex-col gap-3">
      <ChartCard
        words={{
          finding: `${looks.problem}: ${count} in 100`,
          shows: "How sure it is.",
          howToRead: "Out of 100 squares, the filled ones are the chance it gives this answer.",
          source: `This ${noun}, as the model scored it.`,
          table: { head: ["Answer", "In 100"], rows: [[looks.problem, count], ["Something else", 100 - count]] },
        }}
      >
        {() => <Squares data={{ filled: count, color: context.colorOf(looks.key), filledLabel: looks.problem, emptyLabel: "say something else" }} />}
      </ChartCard>
      <ul className="flex min-h-12 flex-col text-base">
        {found.map(({ column, value }, index) => (
          <motion.li key={column} initial={isStill ? false : { opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={reveal(index)}>
            Stands out: {reading(context.words, column, value)}
          </motion.li>
        ))}
        {found.length === 0 ? <li className="text-secondary">Nothing about it is unusual on its own.</li> : null}
      </ul>
    </div>
  );
}
