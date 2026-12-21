import { useId } from "react";
import { Input } from "@/components/ui/Input";
import type { Price } from "@/lib/finopsCost";

/** A labelled dollar input. Postel: `$1.20`, `1.2` and ` 2 ` are all fine. */
export function PriceField({ label, value, price, onChange }: { label: string; value: string; price: Price; onChange: (text: string) => void }) {
  const hint = useId();
  const invalid = price.state === "invalid";
  return (
    <label className="flex flex-col gap-1 text-dense text-secondary">
      {label}
      <Input
        inputMode="decimal"
        autoComplete="off"
        className="num text-right"
        placeholder="Not set"
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? hint : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {invalid ? (
        <span id={hint} className="text-dense text-critical">
          Enter a dollar amount such as 1.20.
        </span>
      ) : null}
    </label>
  );
}
