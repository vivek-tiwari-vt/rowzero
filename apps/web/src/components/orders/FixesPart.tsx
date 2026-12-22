import { DataCell, DataRow, DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { usd, usdDelta } from "@/lib/format";
import { fixName } from "@/lib/orders/describe";

/** Every priced fix with its cost, the chance it goes well and its worth. */
export function FixesPart({ order, context }: { order: Decision; context: OrderContext }) {
  if (order.priced_fixes.length === 0) return <EmptyState message={`No fix was priced for this ${context.words.noun.one}.`} />;
  const fixes = [...order.priced_fixes].sort((a, b) => b.delta_ev_usd - a.delta_ev_usd);
  return (
    <DataTable
      caption="Fixes compared"
      columns={[
        { key: "fix", label: "Fix" },
        { key: "cost", label: "Cost", align: "right" },
        { key: "chance", label: "Goes well", align: "right" },
        { key: "worth", label: "Worth", align: "right" },
      ]}
    >
      {fixes.map((fix) => (
        <DataRow key={JSON.stringify(fix.changes)}>
          <DataCell className="whitespace-normal py-1">{fixName(context.words, fix)}</DataCell>
          <DataCell align="right">{usd(fix.total_cost_usd, 2)}</DataCell>
          <DataCell align="right">{Math.round(fix.p_safe_after * 100)} in 100</DataCell>
          <DataCell align="right">{usdDelta(fix.delta_ev_usd)}</DataCell>
        </DataRow>
      ))}
    </DataTable>
  );
}
