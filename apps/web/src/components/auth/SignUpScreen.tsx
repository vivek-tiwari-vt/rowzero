"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { useSignUp } from "@/hooks/useAuth";
import { fieldError, formError } from "@/lib/fieldError";
import { AuthPage } from "./AuthPage";
import { PersonFields } from "./PersonFields";

export function SignUpScreen() {
  const router = useRouter();
  const signUp = useSignUp();
  const refused = formError(signUp.error, ["name", "email", "password", "team_name"]);
  const detail = signUp.error?.detail;
  return (
    <AuthPage title="Create an account" lead="You get a private space and a team. What you added as a visitor on this browser moves into it.">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const value = (name: string) => String(form.get(name));
          if (await signUp.run({ name: value("name"), email: value("email"), password: value("password"), team_name: value("team_name") })) router.push("/app");
        }}
      >
        <PersonFields detail={detail} />
        <Field label="Team name" name="team_name" autoComplete="organization" required maxLength={60} error={fieldError(detail, "team_name")} />
        {refused ? <ErrorNote error={refused} /> : null}
        <Button type="submit" variant="primary" pending={signUp.pending}>
          Create account
        </Button>
      </form>
      <p className="text-base text-secondary">
        Have one already?{" "}
        <Link href="/signin" className="text-accent-text underline">
          Sign in
        </Link>
      </p>
    </AuthPage>
  );
}
