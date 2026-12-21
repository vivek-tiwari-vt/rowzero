import type { BarRow } from "@/lib/chartData";
import { pct } from "@/lib/format";
import { BarRows } from "./BarRows";

interface Props {
  /** Probability of a safe outcome now (`p_safe`); null when not measured. */
  before: number | null;
  /** Probability after the recommended action (`p_safe_after`); null when there is no rescue. */
  after: number | null;
  label: string;
  live?: boolean;
}

/** Two bars on one 0 to 100% scale: the chance of a safe outcome before the action in the critical colour, after it in the safe colour. */
export function Bullet({ before, after, label, live }: Props) {
  const rows: BarRow[] = [
    { key: "before", label: "Before", value: before, token: "status-critical", text: before === null ? null : pct(before, 1) },
    { key: "after", label: "After", value: after, token: "status-safe", text: after === null ? null : pct(after, 1), missing: "no rescue" },
  ];
  return <BarRows rows={rows} max={1} label={label} live={live} />;
}
