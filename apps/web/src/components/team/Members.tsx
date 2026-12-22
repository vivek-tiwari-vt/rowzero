"use client";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useTeam } from "@/hooks/useTeam";
import { ROLE_MAY, ROLE_NAMES, refusal } from "@/lib/roles";
import { useAccount } from "@/state/account";
import { Invites } from "./Invites";
import { MemberRow } from "./MemberRow";
import { TeamName } from "./TeamName";

export function Members() {
  const { data: me } = useAccount();
  const team = useTeam();
  const why = refusal(me, "manage_team");

  if (!team.data) {
    if (team.error) return <EmptyState message={`Your team could not be loaded. ${team.error.detail}`} action={<Button variant="quiet" onClick={() => void team.reload()}>Try again</Button>} />;
    return <Skeleton className="h-band" />;
  }
  const { data } = team;
  return (
    <>
      {why ? <p className="text-base text-secondary">{why}</p> : null}
      <TeamName name={data.name} canChange={!why} pending={team.change.pending} onRename={team.rename} />
      {team.change.error ? <ErrorNote error={team.change.error} /> : null}
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-title font-medium text-primary">People</h2>
          <p className="text-dense text-secondary">
            {Object.entries(ROLE_MAY)
              .map(([role, may]) => `${ROLE_NAMES[role as keyof typeof ROLE_NAMES]}: ${may.toLowerCase()}`)
              .join("; ")}
            .
          </p>
        </div>
        <ul>
          {data.members.map((member) => (
            <MemberRow key={member.id} member={member} isDemo={data.is_demo} canChange={!why} onRole={team.changeRole} onRemove={team.remove} />
          ))}
        </ul>
      </section>
      <Invites invites={data.invites} canChange={!why} invite={team.invite} onWithdraw={team.withdraw} />
    </>
  );
}
