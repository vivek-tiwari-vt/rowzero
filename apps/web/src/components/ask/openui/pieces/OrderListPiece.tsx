"use client";

import Link from "next/link";
import { StatusWord } from "@/components/data/StatusWord";
import { useWords } from "@/components/shell/useWords";
import { figureOf, nameOf, text } from "@/lib/findings/screens";
import type { Status } from "@/lib/findings/results";
import { problemOf } from "@/lib/labels";
import { withBusiness } from "@/lib/pages";
import type { Row } from "@/lib/screens/rows";
import { useWorkspace } from "@/state/workspace";
import { Plain, useMissing } from "../Frame";
import { Waits } from "./Waits";

export function OrderListPiece({ title, rows }: { title: string; rows: readonly Row[] }) {
  const words = useWords();
  const { activeSlug } = useWorkspace();
  const missing = useMissing(rows);
  return (
    <Plain>
      <p className="text-title font-semibold">{title}</p>
      {missing ? (
        <Waits missing={missing} />
      ) : (
        <ul className="max-h-notify overflow-auto">
          {rows.map((row) => (
            <li key={text(row.decision_id)} className="border-b last:border-b-0">
              <Link
                href={withBusiness(`/app/orders?order=${encodeURIComponent(text(row.decision_id))}`, activeSlug)}
                title={text(row.external_row_id)}
                className="flex min-h-control flex-wrap items-center gap-x-3 gap-y-1 rounded-sm py-2 text-dense hover:bg-subtle"
              >
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-medium text-primary">{nameOf(words, row)}</span>
                  <span className="block text-muted">{problemOf(words, text(row.problem)).short}</span>
                </span>
                <StatusWord words={words} status={text(row.status) as Status} />
                <span className="num font-medium text-primary">{figureOf("at_stake_usd", row.at_stake_usd)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Plain>
  );
}
