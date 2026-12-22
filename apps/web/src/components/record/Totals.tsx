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
import { errorKind } from "@/lib/record/shape";

interface Props {
  figures: Observability | null;
  stretch: string;
  noun: Noun;
}

/** The sparkline as high as its waiting block. */
const SPARK = 32;

/** Totals of the chosen stretch, each with where it has been. */
export const Totals = memo(function Totals({ figures, stretch, noun }: Props) {
  const buckets = figures?.buckets ?? [];
  const check = figures?.steps.find((step) => step.name === "check_order");
  const kind = figures?.errors ? errorKind(figures.steps) : undefined;
  const tiles: FigureTileData[] = [
    { label: `${capital(noun.many)} checked`, value: figures?.orders ?? null, format: "count", trend: buckets.map((bucket) => bucket.orders), note: stretch },
    { label: "Requests answered", value: figures?.requests ?? null, format: "count", trend: buckets.map((bucket) => bucket.requests), note: stretch },
    {
      label: "Runs with an error",
      value: figures?.errors ?? null,
      format: "count",
      trend: buckets.map((bucket) => bucket.errors),
      note: figures?.errors ? (kind ? `${kind}.` : undefined) : stretch,
      // The kind and the link share the one line a note takes.
      link: figures?.errors ? { href: "#went-wrong", label: "See what failed" } : undefined,
    },
    { label: "A usual check run", value: check?.p50_ms ?? null, format: "ms", note: "Half of the runs were quicker" },
  ];
  return (
    <CardRow columns={4}>
      {tiles.map((tile) => (
        <Card key={tile.label}>
          {figures ? (
            <FigureTile data={tile} height={SPARK} />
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
