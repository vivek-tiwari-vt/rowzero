import { ChartCard } from "@/components/charts/ChartCard";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";

/** The budget view's heading, control row and curve, at their size. */
export function BudgetWaiting() {
  return (
    <Section title="What would you spend?" line="Trying budgets starts nothing.">
      <Skeleton className="h-control" />
      {/* The curve's twelve budgets and the chosen one, 32 px each. */}
      <ChartCard height={416} waiting={{ kind: "rows" }} words={{ finding: "", shows: "What the best set of fixes at each budget is expected to keep safe.", howToRead: "", source: "", table: { head: [], rows: [] } }}>
        {() => null}
      </ChartCard>
    </Section>
  );
}
