"use client";

import { useWords } from "@/components/shell/useWords";
import { DataCell, DataRow, DataTable } from "@/components/ui/DataTable";
import { tableOf, withoutFine } from "@/lib/findings/screens";
import type { Row } from "@/lib/screens/rows";
import { Plain, useMissing } from "../Frame";
import { Waits } from "./Waits";

export function TablePiece({ title, rows }: { title: string; rows: readonly Row[] }) {
  const table = tableOf(withoutFine(rows), useWords());
  const missing = useMissing(withoutFine(rows));
  return (
    <Plain>
      <p className="text-title font-semibold">{title}</p>
      {missing ? (
        <Waits missing={missing} />
      ) : (
        <DataTable caption={title} columns={table.head.map((label, at) => ({ key: label, label, align: at ? "right" : "left" }))}>
          {table.rows.map((row, at) => (
            <DataRow key={at}>
              {row.map((cell, column) => (
                <DataCell key={column} align={column ? "right" : "left"}>
                  {cell}
                </DataCell>
              ))}
            </DataRow>
          ))}
        </DataTable>
      )}
    </Plain>
  );
}
