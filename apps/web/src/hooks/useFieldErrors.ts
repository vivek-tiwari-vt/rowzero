import { useState, type FormEvent } from "react";
import { formProblems, type FieldKind } from "@/lib/formCheck";

/**
 * For a `noValidate` form: `check` on submit returns the form's values, or shows what is wrong, focuses the first wrong
 * field and returns null. Typing in a field takes its message away.
 */
export function useFieldErrors(fields: Readonly<Record<string, FieldKind>>) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const check = (form: HTMLFormElement): ((name: string) => string) | null => {
    const data = new FormData(form);
    const value = (name: string) => String(data.get(name) ?? "");
    const found = formProblems(fields, value);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first === undefined) return value;
    (form.elements.namedItem(first) as HTMLElement | null)?.focus();
    return null;
  };
  const onInput = (event: FormEvent<HTMLFormElement>) => {
    const { name } = event.target as HTMLInputElement;
    if (errors[name]) setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => field !== name)));
  };
  return { errors, check, onInput };
}
