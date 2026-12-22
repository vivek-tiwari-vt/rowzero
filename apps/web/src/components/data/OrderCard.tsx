"use client";

import { motion } from "motion/react";
import { Card } from "@/components/ui/Card";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { reading, rowName } from "@/lib/labels";
import { ARRIVE } from "@/lib/motion";
import { orderTitle } from "@/lib/orders/describe";
import { standOut } from "@/lib/orders/standout";

/** The order as a card sliding onto the first station, with its most telling values as words. */
export function OrderCard({ order, context, isStill }: { order: Decision; context: OrderContext; isStill: boolean }) {
  const { words } = context;
  // Not the money: the title says it.
  const usual = context.usual.filter((shape) => shape.column !== context.amount);
  const unusual = standOut(order.masked_payload, usual, context.shares, 4).map((found) => found.column);
  const rest = context.columns.map((column) => column.name).filter((name) => name !== context.amount && words.columns[name] && order.masked_payload[name] != null && !unusual.includes(name));
  const telling = [...unusual, ...rest.sort((a, b) => words.columns[a]!.order - words.columns[b]!.order)].slice(0, 4);
  return (
    <motion.div {...ARRIVE} initial={isStill ? false : ARRIVE.initial}>
      <Card className="gap-3">
        <div>
          <p className="break-words text-title font-semibold">{orderTitle(words, order, context.columns, context.levers.map((lever) => lever.column))}</p>
          <p className="text-micro text-muted" title={order.external_row_id}>
            {rowName(words, order.external_row_id)}, came in {order.created_at.slice(11, 16)} UTC
          </p>
        </div>
        <ul className="flex flex-col text-base">
          {telling.map((column) => (
            <li key={column} className="break-words border-t py-2">
              {reading(words, column, order.masked_payload[column])}
            </li>
          ))}
        </ul>
      </Card>
    </motion.div>
  );
}
