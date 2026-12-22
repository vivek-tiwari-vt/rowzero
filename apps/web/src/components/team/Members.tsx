"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { useFocusSoon } from "@/hooks/useFocusSoon";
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
  const [people, focusSoon] = useFocusSoon<HTMLDivElement>();
  const [done, setDone] = useState("");
  // A removed person's row takes the focus with it, so it moves to the sentence that says what happened.
  const remove = (id: string, name: string) =>
    team.remove(id).then((ok) => {
      if (!ok) return;
      setDone(`${name} was removed.`);
      focusSoon("[data-done]");
    });

  const roles = (
    <dl className="flex flex-col gap-1">
      {Object.entries(ROLE_MAY).map(([role, may]) => (
        <div key={role} className="flex gap-3 text-base">
          <dt className="w-18 shrink-0 font-semibold text-primary">{ROLE_NAMES[role as keyof typeof ROLE_NAMES]}</dt>
          <dd className="min-w-0 text-secondary">{may}</dd>
        </div>
      ))}
    </dl>
  );

  if (!team.data) {
    if (team.error) return <EmptyState message={`Your team could not be loaded. ${team.error.detail}`} action={<Button variant="quiet" onClick={() => void team.reload()}>Try again</Button>} />;
    // The shape of what comes: the name field, then the roles and three people.
    return (
      <>
        {why ? <p className="text-base text-secondary">{why}</p> : null}
        <div className="flex max-w-form flex-col gap-1">
          <div className="flex items-center text-base">
            <Skeleton className="w-badge" />
            &nbsp;
          </div>
          <Skeleton className="h-control" />
        </div>
        <Section title="People" line="What each role may do:">
          {roles}
          <ul>
            {[1, 2, 3].map((row) => (
              <li key={row} className="border-t py-3 first:border-t-0">
                <div className="flex items-center text-base">
                  <Skeleton className="w-badge" />
                  &nbsp;
                </div>
                <div className="flex items-center text-dense">
                  <Skeleton className="w-notify max-w-full" />
                  &nbsp;
                </div>
              </li>
            ))}
          </ul>
        </Section>
      </>
    );
  }
  const { data } = team;
  return (
    <>
      {why ? <p className="text-base text-secondary">{why}</p> : null}
      <TeamName name={data.name} canChange={!why} pending={team.change.pending} onRename={team.rename} />
      {team.change.error ? <ErrorNote error={team.change.error} /> : null}
      <Section title="People" line="What each role may do:">
        {roles}
        <div ref={people} className="flex flex-col">
          <p data-done role="status" tabIndex={-1} className="text-dense text-secondary empty:sr-only">
            {done}
          </p>
          <ul>
            {data.members.map((member) => (
              <MemberRow key={member.id} member={member} isDemo={data.is_demo} canChange={!why} onRole={team.changeRole} onRemove={(id) => void remove(id, member.name)} />
            ))}
          </ul>
        </div>
      </Section>
      <Invites invites={data.invites} canChange={!why} invite={team.invite} onWithdraw={team.withdraw} />
    </>
  );
}
