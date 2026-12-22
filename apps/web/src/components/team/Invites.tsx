"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Select } from "@/components/ui/Select";
import type { useTeam } from "@/hooks/useTeam";
import type { Role, Team } from "@/lib/api/types";
import { ROLE_NAMES } from "@/lib/roles";
import { dayTime } from "@/lib/when";
import { InviteLink } from "./InviteLink";

const OPTIONS = (Object.keys(ROLE_NAMES) as Role[]).map((value) => ({ value, label: ROLE_NAMES[value] }));

interface Props {
  invites: Team["invites"];
  canChange: boolean;
  invite: ReturnType<typeof useTeam>["invite"];
  onWithdraw: (id: string) => unknown;
}

export function Invites({ invites, canChange, invite, onWithdraw }: Props) {
  const [role, setRole] = useState<Role>("approver");
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-title font-medium text-primary">Invite by link</h2>
        <p className="text-dense text-secondary">A link works once and for 7 days. It is shown only now, so copy it and send it yourself.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-badge">
          <Select label="Role for the new person" options={OPTIONS} value={role} disabled={!canChange} onChange={setRole} />
        </span>
        <Button variant={canChange ? "primary" : "quiet"} disabled={!canChange} pending={invite.pending} onClick={() => void invite.run(role)}>
          Make an invite link
        </Button>
      </div>
      {invite.error ? <ErrorNote error={invite.error} /> : null}
      {invite.data ? <InviteLink key={invite.data.id} token={invite.data.token} /> : null}
      {invites.length === 0 ? (
        <p className="text-dense text-muted">No invite is waiting to be used.</p>
      ) : (
        <ul>
          {invites.map((waiting) => (
            <li key={waiting.id} className="flex flex-wrap items-center gap-4 border-t py-2">
              <p className="num min-w-0 flex-1 text-base text-primary">
                {ROLE_NAMES[waiting.role as Role]}, runs out {dayTime(waiting.expires_at)}
              </p>
              <Button variant="ghost" disabled={!canChange} onClick={() => void onWithdraw(waiting.id)}>
                Withdraw
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
