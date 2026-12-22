"use client";

import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { useChangePassword } from "@/hooks/useAuth";
import { fieldError, formError } from "@/lib/fieldError";

export function Password() {
  const change = useChangePassword();
  const refused = formError(change.error, ["current_password", "new_password"]);
  const detail = change.error?.detail;
  return (
    <form
      className="flex max-w-form flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        if (await change.run({ current_password: String(data.get("current")), new_password: String(data.get("new")) })) form.reset();
      }}
    >
      <h2 className="text-title font-medium text-primary">Password</h2>
      <Field label="Current password" name="current" type="password" autoComplete="current-password" required error={fieldError(detail, "current_password")} />
      <Field label="New password" name="new" type="password" autoComplete="new-password" required minLength={10} maxLength={200} hint="At least 10 characters. Your other sessions are signed out." error={fieldError(detail, "new_password")} />
      {refused ? <ErrorNote error={refused} /> : null}
      {change.data && !change.error && !change.pending ? <p role="status" className="text-base text-safe">Password changed.</p> : null}
      <Button type="submit" variant="quiet" pending={change.pending} className="self-start">
        Change password
      </Button>
    </form>
  );
}
