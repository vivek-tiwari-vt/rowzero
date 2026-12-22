"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import type { useTeam } from "@/hooks/useTeam";
import type { Role, Team } from "@/lib/api/types";
import { ROLE_NAMES } from "@/lib/roles";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { dayTime } from "@/lib/when";
import { InviteLink } from "./InviteLink";

const OPTIONS = (Object.keys(ROLE_NAMES) as Role[]).map((value) => ({ value, label: ROLE_NAMES[value] }));

interface Props {
  invites: Team["invites"];
  canChange: boolean;
  invite: ReturnType<typeof useTeam>["invite"];
  onWithdraw: (id: string) => Promise<unknown>;
}

export function Invites({ invites, canChange, invite, onWithdraw }: Props) {
  const [role, setRole] = useState<Role>("approver");
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  const [done, setDone] = useState("");
  // The pressed button goes with its row, so the focus moves to the sentence that says what happened.
  const withdraw = (id: string) =>
    void onWithdraw(id).then((ok) => {
      if (!ok) return;
      setDone("Invite withdrawn.");
      focusSoon("[data-done]");
    });
  return (
    <Section title="Invite by link" line="A link works once and for 7 days. It is shown only now, so copy it and send it yourself.">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-badge">
          <Select label="Role for the new person" options={OPTIONS} value={role} disabled={!canChange} onChange={setRole} />
        </span>
        <Button variant={canChange ? "primary" : "quiet"} disabled={!canChange} pending={invite.pending} onClick={() => void invite.run(role)}>
          Make an invite link
        </Button>
      </div>
      {invite.error ? <ErrorNote error={invite.error} /> : null}
      <div role="status" className="empty:sr-only">{invite.data ? <InviteLink key={invite.data.id} token={invite.data.token} /> : null}</div>
      <div ref={box} className="contents">
        <p data-done role="status" tabIndex={-1} className="text-dense text-secondary empty:sr-only">
          {done}
        </p>
      </div>
      {invites.length === 0 ? (
        <p className="text-dense text-muted">No invite is waiting to be used.</p>
      ) : (
        <ul>
          {invites.map((waiting) => (
            <li key={waiting.id} className="flex flex-wrap items-center gap-4 border-t py-2 first:border-t-0">
              <p className="num min-w-0 flex-1 text-base text-primary">
                {ROLE_NAMES[waiting.role as Role]}, runs out {dayTime(waiting.expires_at)}
              </p>
              <Button variant="danger" disabled={!canChange} onClick={() => withdraw(waiting.id)}>
                Withdraw
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
