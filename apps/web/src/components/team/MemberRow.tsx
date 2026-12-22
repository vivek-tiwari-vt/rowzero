"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useSwitchMember } from "@/hooks/useAuth";
import type { Role, Team } from "@/lib/api/types";
import { ROLE_NAMES } from "@/lib/roles";
import { dayTime } from "@/lib/when";

const OPTIONS = (Object.keys(ROLE_NAMES) as Role[]).map((value) => ({ value, label: ROLE_NAMES[value] }));

interface Props {
  member: Team["members"][number];
  isDemo: boolean;
  canChange: boolean;
  onRole: (memberId: string, role: Role) => unknown;
  onRemove: (memberId: string) => unknown;
}

export function MemberRow({ member, isDemo, canChange, onRole, onRemove }: Props) {
  const switchTo = useSwitchMember();
  const [asking, setAsking] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t py-3">
      {/* On a phone the name takes its own line, and the controls go under it. */}
      <div className="min-w-0 flex-1 max-md:basis-full">
        <p className="break-words text-base font-medium text-primary">
          {member.name}
          {member.is_you ? <span className="ml-2 text-dense font-normal text-muted">You</span> : null}
        </p>
        <p className="num break-all text-dense text-muted">
          {member.email}, joined {dayTime(member.joined_at)}
        </p>
      </div>
      {isDemo && !member.is_you ? (
        <Button variant="ghost" pending={switchTo.pending} onClick={() => void switchTo.run(member.id)}>
          See it as {member.name.split(" ")[0]}
        </Button>
      ) : null}
      <span className="w-badge">
        <Select label={`Role of ${member.name}`} options={OPTIONS} value={member.role as Role} disabled={!canChange} onChange={(role) => void onRole(member.id, role)} />
      </span>
      {/* One width for "Leave" and "Remove", so the role selects line up. */}
      <Button variant="danger" className="w-18 px-0" disabled={!canChange} onClick={() => setAsking(true)}>
        {member.is_you ? "Leave" : "Remove"}
      </Button>
      <Modal open={asking} onClose={() => setAsking(false)} title={member.is_you ? "Leave the team?" : `Remove ${member.name}?`}>
        <p className="text-base text-secondary">
          {member.is_you ? "You are signed out and lose the team's private businesses." : "They are signed out and lose the team's private businesses."} This cannot be undone.
        </p>
        <Button
          variant="primary"
          onClick={() => {
            setAsking(false);
            void onRemove(member.id);
          }}
        >
          {member.is_you ? "Leave the team" : `Remove ${member.name}`}
        </Button>
      </Modal>
      {switchTo.error ? <p className="w-full text-dense text-critical">{switchTo.error.detail}</p> : null}
    </li>
  );
}
