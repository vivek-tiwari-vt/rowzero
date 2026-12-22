"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useInvitePreview, useJoin } from "@/hooks/useAuth";
import { formError } from "@/lib/fieldError";
import { ROLE_MAY, ROLE_NAMES } from "@/lib/roles";
import { AuthPage } from "./AuthPage";
import { PersonFields } from "./PersonFields";

export function JoinScreen({ token }: { token: string }) {
  const router = useRouter();
  const invite = useInvitePreview(token);
  const join = useJoin();
  const refused = formError(join.error, ["name", "email", "password"]);

  if (!invite.data) {
    const dead = invite.error?.status === 404;
    const lead = !invite.error ? "Opening your invite." : dead ? "This invite link does not work. It may have been used already or have run out; ask for a new one." : "Your invite could not be opened just now.";
    return (
      <AuthPage title="Join a team" lead={lead}>
        {invite.error ? (
          <>
            {dead ? null : <ErrorNote error={invite.error} />}
            {dead ? null : (
              <Button variant="primary" pending={invite.loading} onClick={() => void invite.reload()}>
                Try again
              </Button>
            )}
            <Link href="/app" className="text-base text-accent-text underline">
              Open the app
            </Link>
          </>
        ) : (
          <Skeleton className="h-toast" />
        )}
      </AuthPage>
    );
  }
  const { team_name, role } = invite.data;
  return (
    <AuthPage title={`Join ${team_name}`} lead={`You are invited as ${ROLE_NAMES[role]}: ${ROLE_MAY[role].toLowerCase()}.`}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const value = (name: string) => String(form.get(name));
          if (await join.run({ token, name: value("name"), email: value("email"), password: value("password") })) router.push("/app");
        }}
      >
        <PersonFields detail={join.error?.detail} />
        {refused ? <ErrorNote error={refused} /> : null}
        <Button type="submit" variant="primary" pending={join.pending}>
          Join the team
        </Button>
      </form>
    </AuthPage>
  );
}
