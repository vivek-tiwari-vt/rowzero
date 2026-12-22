import { Field } from "@/components/ui/Field";
import { fieldError } from "@/lib/fieldError";

/** Name, email and a new password: the same for signing up and joining. `errors` is what the form found, `detail` what the API said. */
export function PersonFields({ detail, errors }: { detail: string | undefined; errors: Record<string, string> }) {
  return (
    <>
      <Field label="Your name" name="name" autoComplete="name" required maxLength={60} error={errors.name ?? fieldError(detail, "name")} />
      <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={254} error={errors.email ?? fieldError(detail, "email")} />
      <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} hint="At least 10 characters." error={errors.password ?? fieldError(detail, "password")} />
    </>
  );
}
