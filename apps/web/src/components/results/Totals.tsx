import { FigureTile } from "@/components/charts/FigureTile";
import { Card } from "@/components/ui/Card";
import { CardRow } from "@/components/ui/CardRow";
import { Skeleton } from "@/components/ui/Skeleton";
import { resultsFigures } from "@/lib/findings/results";
import type { ResultsData } from "./shared";

/** Four totals over the orders shown. */
export function Totals({ data }: { data: ResultsData }) {
  const { context, insights, failed, shown } = data;
  return (
    <CardRow columns={4}>
      {resultsFigures(shown, context.words.noun).map((figure) => (
        <Card key={figure.label}>
          {insights ? (
            <FigureTile data={figure} />
          ) : (
            <div className="flex flex-col gap-1">
              <p className="text-dense text-secondary">{figure.label}</p>
              {failed ? <p className="text-figure font-medium text-muted">Not loaded</p> : <Skeleton className="h-8" />}
              <div className="py-1">{failed ? null : <Skeleton className="h-8" />}</div>
            </div>
          )}
        </Card>
      ))}
    </CardRow>
  );
}
