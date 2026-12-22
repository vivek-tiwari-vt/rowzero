import { useMemo } from "react";
import type { ColumnProfile, Insights, Lever, WorkspaceDetail } from "@/lib/api/types";
import { wordsFor, type IndustryWords } from "@/lib/labels";
import type { Share, Usual } from "@/lib/orders/standout";
import { classIdentity, classToken, type SeriesKey } from "@/lib/palette";
import { useWorkspace } from "@/state/workspace";

/** What it takes to show any order of the chosen business in plain words. */
export interface OrderContext {
  words: IndustryWords;
  safe: readonly string[];
  classes: readonly string[];
  columns: readonly ColumnProfile[];
  levers: readonly Lever[];
  threshold: number;
  /** The column that holds an order's money, which its title already says. */
  amount: string;
  colorOf: (problem: string) => SeriesKey;
  usual: readonly Usual[];
  shares: readonly Share[];
}

/** `insights` brings what is usual; without it nothing stands out yet. */
export function orderContext(slug: string, detail: WorkspaceDetail, insights: Insights | null): OrderContext {
  const { class_definitions, safe_classes, ood_threshold } = detail.policy;
  const columns = detail.schema_profile.columns;
  const identity = classIdentity(Object.keys(class_definitions), safe_classes);
  return {
    words: wordsFor(slug, { classes: class_definitions, safe_classes, columns, levers: detail.controllable_levers }),
    safe: safe_classes,
    classes: Object.keys(class_definitions),
    columns,
    levers: detail.controllable_levers,
    threshold: ood_threshold,
    amount: detail.value_at_risk_column,
    colorOf: (problem) => classToken(identity, problem),
    usual: insights?.usual ?? [],
    shares: insights?.values ?? [],
  };
}

/** Null until the business is loaded. */
export function useOrderContext(insights: Insights | null): OrderContext | null {
  const { activeSlug, detail } = useWorkspace();
  return useMemo(() => (detail ? orderContext(activeSlug, detail, insights) : null), [activeSlug, detail, insights]);
}
