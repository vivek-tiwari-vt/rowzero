"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { useSignIn } from "@/hooks/useAuth";
import { AuthPage } from "./AuthPage";
import { TryTeam } from "@/components/shell/TryTeam";

export function SignInScreen() {
  const router = useRouter();
  const signIn = useSignIn();
  return (
    <AuthPage title="Sign in" lead="Signing in opens your team's private businesses. Every demo business works without it.">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          if (await signIn.run({ email: String(form.get("email")), password: String(form.get("password")) })) router.push("/app");
        }}
      >
        <Field label="Email" name="email" type="email" autoComplete="username" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        {signIn.error ? <ErrorNote error={signIn.error} /> : null}
        <Button type="submit" variant="primary" pending={signIn.pending}>
          Sign in
        </Button>
      </form>
      <p className="text-dense text-muted">There is no password reset, because this demo sends no email.</p>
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
    </AuthPage>
  );
}
