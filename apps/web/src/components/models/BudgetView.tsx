"use client";

import Link from "next/link";
import { useState } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { Button } from "@/components/ui/Button";
import { DataCell, DataRow, DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { useFixPlan } from "@/hooks/useModels";
import type { Datum } from "@/lib/charts";
import { integer, usd } from "@/lib/format";
import { fixOf, rowName, type IndustryWords } from "@/lib/labels";
import { budgetSteps, money } from "@/lib/models/budget";
import { withBusiness } from "@/lib/pages";
import { BudgetWaiting } from "./BudgetWaiting";

interface Props {
  slug: string;
  words: IndustryWords;
  /** The budget "Work through the waiting list" holds now. */
  saved: number;
  waiting: number;
  /** It starts the fixes without asking. */
  isAlone: boolean;
  onStart: (budget: number) => void;
  isPrimary: boolean;
  pending: boolean;
  why: string | null;
  /** Why the budget may not be changed by this person. */
  whyChange: string | null;
  error: string | null;
}

export function BudgetView({ slug, words, saved, waiting, isAlone, onStart, isPrimary, pending, why, whyChange, error }: Props) {
  const [typed, setTyped] = useState<number | null>(null);
  const budget = typed ?? saved;
  const setBudget = (value: number) => setTyped(Math.min(100_000, Math.max(0, value || 0)));
  const { answer: plan, isStale, error: planError, retry } = useFixPlan(slug, budget, String(waiting));
  const [top, setTop] = useState(0);
  // The slider's end only grows, so it never runs from the pointer.
  const reach = Math.ceil(Math.max(saved, ...(plan?.curve.map((point) => point.budget_usd) ?? [])));
  if (reach > top) setTop(reach);

  if (planError && !plan) return <LoadError error={planError} onRetry={retry} />;
  if (!plan) return <BudgetWaiting />;
  // The plan shown is for its own budget, which is not the typed one while a new plan is on its way or has failed.
  const steps = budgetSteps(plan);
  const curve: Datum[] = steps.map((point) => ({ id: String(point.budget_usd), label: `Up to ${money(point.budget_usd)}`, value: point.worth_usd, note: `${integer(point.fixes)} ${point.fixes === 1 ? "fix" : "fixes"}` }));
  const compared: Datum[] = [
    { id: "best", label: "Best set", value: plan.worth_usd, color: "series-1" },
    { id: "order", label: "In the order they came in", value: plan.in_order_usd, color: "series-none" },
  ];
  const needsSave = budget !== saved;
  const blocked = why ?? (needsSave ? whyChange : null);
  const count = plan.chosen.length;
  const theWaiting = `${integer(plan.waiting)} waiting ${plan.waiting === 1 ? words.noun.one : words.noun.many}`;
  return (
    <>
      <Section title="What would you spend?" line={`${integer(plan.waiting)} ${plan.waiting === 1 ? `${words.noun.one} waits` : `${words.noun.many} wait`} for a fix. Trying budgets starts nothing.`}>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-base text-secondary">
            Budget $
            <span className="w-badge">
              <Input type="number" min={0} className="num text-right" value={budget} onChange={(event) => setBudget(Number(event.target.value))} />
            </span>
          </label>
          <input type="range" aria-label="Budget in dollars" min={0} max={Math.max(top, 1)} step={1} value={Math.min(budget, top)} onChange={(event) => setBudget(Number(event.target.value))} className="h-8 min-w-0 flex-1 accent-accent-text max-md:h-toolbar" />
        </div>
        {planError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="text-dense text-critical">{planError.detail}</p>
            <Button variant="quiet" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : null}
        <ChartCard
          height={curve.length * 32}
          empty={plan.waiting ? null : "Budgets are compared here once something waits for a fix."}
          words={{
            finding: `${money(plan.budget_usd)} is expected to keep ${money(plan.worth_usd)} safe${isStale && !planError ? ", asking again…" : ""}`,
            shows: "What the best set of fixes at each budget is expected to keep safe, before the fixes' cost.",
            howToRead: "Each step is a bigger budget. Choose a bar to use that budget. Where the bars stop growing, more money buys nothing.",
            source: `${theWaiting}; one fix each, none that costs more than it is expected to keep safe.`,
            table: { head: ["Budget", "Kept safe, before cost", "Fixes"], rows: steps.map((p) => [money(p.budget_usd), money(p.worth_usd), p.fixes]) },
          }}
        >
          {() => <BarRows rows={curve} format="usd" lead={String(plan.budget_usd)} onPick={(id) => setBudget(Number(id))} />}
        </ChartCard>
      </Section>
      <Section title="The fixes it would choose" line={count ? `${integer(count)} for ${money(plan.cost_usd)}; ${integer(plan.left_out)} left for you.` : "No fix is worth its cost within this budget."}>
        {count ? (
          <>
            <ChartCard
              height={160}
              words={{
                finding: plan.worth_usd > plan.in_order_usd ? `Choosing well is expected to keep ${money(plan.worth_usd - plan.in_order_usd)} more safe` : "Here taking them in order does just as well",
                shows: "The same budget, spent two ways.",
                howToRead: "Longer is more money expected to be kept safe, before the fixes' cost.",
                source: `${theWaiting}.`,
                table: { head: ["Way", "Kept safe, before cost"], rows: compared.map((d) => [d.label, money(d.value ?? 0)]) },
              }}
            >
              {() => <BarRows rows={compared} format="usd" />}
            </ChartCard>
            <DataTable caption="Chosen fixes" columns={[{ key: "row", label: words.noun.id }, { key: "fix", label: "Fix" }, { key: "cost", label: "Cost", align: "right" }, { key: "worth", label: "Worth", align: "right" }]}>
              {plan.chosen.map((fix) => (
                <DataRow key={fix.decision_id}>
                  <DataCell>
                    <Link className="hit text-accent-text underline" title={fix.external_row_id} href={withBusiness(`/app/orders?order=${fix.decision_id}`, slug)}>
                      {rowName(words, fix.external_row_id)}
                    </Link>
                  </DataCell>
                  <DataCell>{Object.entries(fix.changes).map(([column, value]) => fixOf(words, column, value).name).join(", ")}</DataCell>
                  <DataCell align="right">{usd(fix.cost_usd, 2)}</DataCell>
                  <DataCell align="right">{usd(fix.worth_usd - fix.cost_usd, 2)}</DataCell>
                </DataRow>
              ))}
            </DataTable>
            <div className="flex max-w-prose flex-col items-start gap-1">
              <Button variant={isPrimary ? "primary" : "quiet"} pending={pending} disabled={blocked !== null || isStale} onClick={() => onStart(budget)}>
                {isAlone ? `Start these for ${money(plan.cost_usd)}` : "Start these"}
              </Button>
              <p className="text-dense text-secondary">
                {blocked ??
                  (planError ? `No plan could be made for ${money(budget)} yet.` : null) ??
                  `Runs "Work through the waiting list"${needsSave ? ` and saves ${money(budget)} as its budget` : ""}. It plans again from what waits then${isAlone ? " and starts without asking." : ", and asks you before it starts anything."}`}
              </p>
              {error ? <p role="alert" className="text-dense text-critical">{error}</p> : null}
            </div>
          </>
        ) : null}
      </Section>
    </>
  );
}
