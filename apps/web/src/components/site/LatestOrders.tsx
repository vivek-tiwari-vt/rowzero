import { ChanceBar } from "@/components/data/ChanceBar";
import { OrderLine } from "@/components/data/OrderLine";
import { Standouts } from "@/components/data/Standouts";
import { StatusWord } from "@/components/data/StatusWord";
import { UnusualSteps } from "@/components/data/UnusualSteps";
import { DataCell, DataRow, DataTable } from "@/components/ui/DataTable";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { problemOf } from "@/lib/labels";
import { capital } from "@/lib/labels/text";
import { COLUMNS } from "@/lib/orders/columns";
import { bestFix, looksOf, orderTitle, orderWhen } from "@/lib/orders/describe";

/** The latest orders as a table where there is room, and as lines on a phone or a small tablet. */
export function LatestOrders({ orders, context, onOpen }: { orders: readonly Decision[]; context: OrderContext; onOpen: (id: string) => void }) {
  const { words } = context;
  const fixed = context.levers.map((lever) => lever.column);
  // The Orders screen's own columns, in its order.
  const columns = COLUMNS.map(({ key, label }) => ({ key, label: key === "order" ? words.noun.id : label, align: key === "fix" ? ("right" as const) : undefined }));
  return (
    <>
      <div className="hidden lg:block">
        <DataTable caption={`Latest ${words.noun.many}`} columns={columns}>
          {orders.map((order) => {
            const looks = looksOf(words, order, context.safe);
            const best = bestFix(words, order);
            return (
              <DataRow key={order.id}>
                <DataCell className="whitespace-normal py-2">
                  <button type="button" onClick={() => onOpen(order.id)} title={order.external_row_id} className="flex min-h-control flex-col justify-center rounded-sm text-left">
                    <span className="font-medium text-accent-text">{orderTitle(words, order, context.columns, fixed)}</span>
                    <span className="text-micro text-muted">{orderWhen(words, order)}</span>
                  </button>
                </DataCell>
                <DataCell>
                  <Standouts row={order.masked_payload} context={context} single />
                </DataCell>
                <DataCell>{looks.fine ? <span className="text-muted">Fine</span> : <ChanceBar name={problemOf(words, looks.key).short} full={looks.problem} share={looks.share} color={context.colorOf(looks.key)} />}</DataCell>
                <DataCell>
                  <UnusualSteps score={order.ood_score} threshold={context.threshold} />
                </DataCell>
                <DataCell align="right" className="whitespace-normal">
                  {best ? (
                    <>
                      <span className="block text-micro text-secondary">{best.name}</span>
                      <span className="font-medium">{best.worth}</span>
                    </>
                  ) : null}
                </DataCell>
                <DataCell>
                  <StatusWord words={words} status={order.execution_status} />
                </DataCell>
              </DataRow>
            );
          })}
        </DataTable>
      </div>
      <ul className="lg:hidden" aria-label={`${capital(words.noun.many)}, latest first`}>
        {orders.map((order) => (
          <li key={order.id} className="border-t">
            <OrderLine order={order} context={context} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </>
  );
}
