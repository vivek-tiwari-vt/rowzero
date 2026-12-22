"use client";

import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { Section } from "@/components/ui/Section";
import { useChangePassword } from "@/hooks/useAuth";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import { fieldError, formError } from "@/lib/fieldError";

export function Password() {
  const change = useChangePassword();
  const refused = formError(change.error, ["current_password", "new_password"]);
  const detail = change.error?.detail;
  const { errors, check, onInput } = useFieldErrors({ current: "password", new: "newPassword" });
  return (
    <Section title="Password">
      <form
        noValidate
        onInput={onInput}
        className="flex max-w-form flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const value = check(form);
          if (value && (await change.run({ current_password: value("current"), new_password: value("new") }))) form.reset();
        }}
      >
        <Field label="Current password" name="current" type="password" autoComplete="current-password" required error={errors.current ?? fieldError(detail, "current_password")} />
        <Field label="New password" name="new" type="password" autoComplete="new-password" required minLength={10} maxLength={200} hint="At least 10 characters. Your other sessions are signed out." error={errors.new ?? fieldError(detail, "new_password")} />
        {refused ? <ErrorNote error={refused} /> : null}
        {change.data && !change.error && !change.pending ? <p role="status" className="text-base text-safe">Password changed.</p> : null}
        <Button type="submit" variant="quiet" pending={change.pending} className="self-start">
          Change password
        </Button>
      </form>
    </Section>
  );
}
