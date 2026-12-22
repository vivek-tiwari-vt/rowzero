import { OrderLine } from "@/components/data/OrderLine";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { WaitingLine } from "./WaitingLine";

/** Narrower than this a column leaves an order's name no room. */
const COLUMNS = { 2: "lg:grid-cols-2", 3: "lg:grid-cols-2 xl:grid-cols-3" } as const;

type Props = { columns: keyof typeof COLUMNS } & (
  | { context: OrderContext; orders: readonly Decision[]; onOpen: (id: string) => void }
  /** On their way: `count` shapes of an order stand where they will. */
  | { orders: null; count: number }
);

/** Orders side by side on the page, a hairline above each. */
export function OrderGrid(props: Props) {
  return (
    <ul className={cn("grid grid-cols-1 gap-x-6", COLUMNS[props.columns])}>
      {props.orders
        ? props.orders.map((order) => (
            <li key={order.id} className="min-w-0 border-t">
              {/* The hover shape sticks out, so the words keep the page's left edge. */}
              <div className="-mx-2">
                <OrderLine order={order} context={props.context} onOpen={props.onOpen} />
              </div>
            </li>
          ))
        : Array.from({ length: props.count }, (_, index) => (
            <li key={index} className="flex min-w-0 flex-col gap-1 border-t py-3">
              <span>
                <WaitingLine size="text-base" />
                <WaitingLine size="text-micro" />
              </span>
              <span>
                <WaitingLine size="text-base" />
                <WaitingLine size="text-micro" />
              </span>
              <WaitingLine size="text-dense" />
              <WaitingLine size="text-dense" />
            </li>
          ))}
    </ul>
  );
}
