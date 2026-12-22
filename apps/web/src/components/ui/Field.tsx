import { useId, type InputHTMLAttributes } from "react";
import { Input } from "./Input";

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** What the value must have, shown before it is wrong. */
  hint?: string;
  error?: string | null;
}

/** A labelled input whose hint and error are read with it. */
export function Field({ label, hint, error, ...input }: Props) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-base font-medium text-primary">
        {label}
      </label>
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={hint || error ? `${id}-note` : undefined} {...input} />
      {hint || error ? (
        <p role={error ? "alert" : undefined} id={`${id}-note`} className={error ? "text-dense text-critical" : "text-dense text-muted"}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}
