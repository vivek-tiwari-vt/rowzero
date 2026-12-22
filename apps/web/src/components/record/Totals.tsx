"use client";

import { memo } from "react";
import { FigureTile } from "@/components/charts/FigureTile";
import { Card } from "@/components/ui/Card";
import { CardRow } from "@/components/ui/CardRow";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Observability } from "@/lib/api/types";
import type { FigureTileData } from "@/lib/charts";
import type { Noun } from "@/lib/findings/record";
import { capital } from "@/lib/labels/text";

interface Props {
  figures: Observability | null;
  stretch: string;
  isOneBusiness: boolean;
  noun: Noun;
}

/** Totals of the chosen stretch, each with where it has been. */
export const Totals = memo(function Totals({ figures, stretch, isOneBusiness, noun }: Props) {
  const buckets = figures?.buckets ?? [];
  const check = figures?.steps.find((step) => step.name === "check_order");
  const tiles: FigureTileData[] = [
    { label: `${capital(noun.many)} checked`, value: figures?.orders ?? null, format: "count", trend: buckets.map((bucket) => bucket.orders), note: stretch },
    { label: "Runs with an error", value: figures?.errors ?? null, format: "count", trend: buckets.map((bucket) => bucket.errors), note: stretch },
    { label: "A usual check run", value: check?.p50_ms ?? null, format: "ms", note: "Half of the runs were quicker" },
  ];
  // A request that only reads is stored under no business, so for one business the figure would be false.
  if (!isOneBusiness) tiles.splice(1, 0, { label: "Requests answered", value: figures?.requests ?? null, format: "count", trend: buckets.map((bucket) => bucket.requests), note: stretch });
  return (
    <CardRow columns={isOneBusiness ? 3 : 4}>
      {tiles.map((tile) => (
        <Card key={tile.label}>
          {figures ? (
            <FigureTile data={tile} />
          ) : (
            <div className="flex flex-col gap-1">
              <Skeleton className="h-pill" />
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
              <Skeleton className="h-pill" />
            </div>
          )}
        </Card>
      ))}
    </CardRow>
  );
});
