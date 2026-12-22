"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useInvitePreview, useJoin } from "@/hooks/useAuth";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import { formError } from "@/lib/fieldError";
import { ROLE_MAY, ROLE_NAMES } from "@/lib/roles";
import { AuthPage } from "./AuthPage";
import { PersonFields } from "./PersonFields";

export function JoinScreen({ token }: { token: string }) {
  const router = useRouter();
  const invite = useInvitePreview(token);
  const join = useJoin();
  const refused = formError(join.error, ["name", "email", "password"]);
  const { errors, check, onInput } = useFieldErrors({ name: "name", email: "email", password: "newPassword" });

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
            <Link href="/app" className="lone-link self-start text-base">
              Open the app
            </Link>
          </>
        ) : (
          // The shape of the form that is coming: three fields and the button.
          <div className="flex flex-col gap-4">
            {/* The space beside each block gives it the height of the line it stands for. */}
            {["name", "email", "password"].map((field) => (
              <div key={field} className="flex flex-col gap-1">
                <div className="flex items-center text-base">
                  <Skeleton className="w-badge" />
                  &nbsp;
                </div>
                <Skeleton className="h-control" />
                {field === "password" ? (
                  <div className="flex items-center text-dense">
                    <Skeleton className="w-badge" />
                    &nbsp;
                  </div>
                ) : null}
              </div>
            ))}
            <Skeleton className="h-control" />
          </div>
        )}
      </AuthPage>
    );
  }
  const { team_name, role } = invite.data;
  return (
    <AuthPage title={`Join ${team_name}`} lead={`You are invited as ${ROLE_NAMES[role]}: ${ROLE_MAY[role].toLowerCase()}.`}>
      <form
        noValidate
        onInput={onInput}
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const value = check(event.currentTarget);
          if (value && (await join.run({ token, name: value("name"), email: value("email"), password: value("password") }))) router.push("/app");
        }}
      >
        <PersonFields detail={join.error?.detail} errors={errors} />
        {refused ? <ErrorNote error={refused} /> : null}
        <Button type="submit" variant="primary" pending={join.pending}>
          Join the team
        </Button>
      </form>
    </AuthPage>
  );
}
