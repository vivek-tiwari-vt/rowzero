import Link from "next/link";
import { memo } from "react";
import { FigureTile } from "@/components/charts/FigureTile";
import { Card } from "@/components/ui/Card";
import { CardRow } from "@/components/ui/CardRow";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Insights } from "@/lib/api/types";
import type { Arrival } from "@/lib/arrivals";
import { homeFigures } from "@/lib/findings/home";
import type { Noun } from "@/lib/findings/record";
import { withBusiness } from "@/lib/pages";
import { WaitingLine } from "./WaitingLine";

interface Props {
  insights: Insights | null;
  /** Every order as the live line has it; null until all are known. */
  orders: readonly Arrival[] | null;
  failed: boolean;
  noun: Noun;
  slug: string;
}

/** Four totals, each with where it has been; a tile opens the page that explains it. */
export const Figures = memo(function Figures({ insights, orders, failed, noun, slug }: Props) {
  return (
    <CardRow columns={4}>
      {homeFigures(insights?.points ?? null, noun, orders).map((figure) => (
        <Link key={figure.label} href={withBusiness(figure.path, slug)} className="group flex rounded-lg">
          <Card className="w-full group-hover:border-strong">
            {insights || failed ? (
              <FigureTile data={figure} />
            ) : (
              <div className="flex flex-col gap-1">
                <p className="text-dense text-secondary">{figure.label}</p>
                <Skeleton className="h-8" />
                <div className="py-1">
                  <Skeleton className="h-8" />
                </div>
                <WaitingLine size="text-dense" />
              </div>
            )}
          </Card>
        </Link>
      ))}
    </CardRow>
  );
});
