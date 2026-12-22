"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { TryTeam } from "@/components/shell/TryTeam";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { useSignIn } from "@/hooks/useAuth";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import { AuthPage } from "./AuthPage";

export function SignInScreen() {
  const router = useRouter();
  const signIn = useSignIn();
  const { errors, check, onInput } = useFieldErrors({ email: "email", password: "password" });
  return (
    <AuthPage
      title="Sign in"
      lead="Signing in opens your team's private businesses. Every demo business works without it."
      after={
        <>
          <TryTeam />
          <p className="text-base text-secondary">
            New here?{" "}
            <Link href="/signup" className="text-accent-text underline">
              Create an account
            </Link>{" "}
            or{" "}
            <Link href="/app" className="text-accent-text underline">
              look around without one
            </Link>
            .
          </p>
        </>
      }
    >
      <form
        noValidate
        onInput={onInput}
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const value = check(event.currentTarget);
          if (value && (await signIn.run({ email: value("email"), password: value("password") }))) router.push("/app");
        }}
      >
        <Field label="Email" name="email" type="email" autoComplete="username" required error={errors.email} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required error={errors.password} />
        {signIn.error ? <ErrorNote error={signIn.error} /> : null}
        <Button type="submit" variant="primary" pending={signIn.pending}>
          Sign in
        </Button>
      </form>
      <p className="text-dense text-muted">There is no password reset, because this demo sends no email.</p>
    </AuthPage>
  );
}
