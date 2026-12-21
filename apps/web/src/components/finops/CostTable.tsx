import { ms, usd } from "@/lib/format";
import type { CostRow } from "./costRows";

const figure = (value: number) => usd(value, value < 1 ? 4 : 2);

export function CostTable({ rows }: { rows: CostRow[] }) {
  return (
    <table aria-label="Cost per 10,000 decisions" className="w-full border-collapse text-left text-base">
      <thead>
        <tr className="h-row border-b text-dense text-muted">
          <th scope="col" className="font-medium">
            Option
          </th>
          <th scope="col" className="font-medium">
            Computed from
          </th>
          <th scope="col" className="text-right font-medium">
            Per 10,000 decisions
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="h-row border-b">
            <th scope="row" className="pr-4 text-left font-normal text-primary">
              {row.label}
            </th>
            <td className="pr-4 text-dense text-secondary">
              {row.hourlyUsd !== null && row.perRowMs !== null ? (
                <span className="num">
                  {usd(row.hourlyUsd, 2)} per hour at {ms(row.perRowMs)} per row
                </span>
              ) : null}
            </td>
            <td className="num text-right font-semibold text-primary">
              {row.costUsd !== null ? figure(row.costUsd) : <span className="font-normal text-muted">{row.missing}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
