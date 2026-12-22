"use client";

import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Popover } from "@/components/ui/Popover";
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

/** Name and address, then what can be done: in one row, or on a phone the role across the width and the rest behind "more". */
export function MemberRow({ member, isDemo, canChange, onRole, onRemove }: Props) {
  const switchTo = useSwitchMember();
  const [asking, setAsking] = useState(false);
  const [more, setMore] = useState(false);
  const seeAs = isDemo && !member.is_you ? `See it as ${member.name.split(" ")[0]}` : null;
  const leave = member.is_you ? "Leave" : "Remove";
  const ask = () => {
    setMore(false);
    setAsking(true);
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t py-3 first:border-t-0">
      <div className="min-w-0 flex-1 max-md:basis-full">
        <p className="break-words text-base font-semibold text-primary">
          {member.name}
          {member.is_you ? <span className="ml-2 text-dense font-normal text-muted">You</span> : null}
        </p>
        {/* A sample team's made-up addresses are long and say nothing, so they wait in the title. */}
        <p className="num break-all text-dense text-muted" title={isDemo ? member.email : undefined}>
          {isDemo ? "Sample person" : member.email}, joined {dayTime(member.joined_at)}
        </p>
      </div>
      {seeAs ? (
        <Button variant="ghost" pending={switchTo.pending} onClick={() => void switchTo.run(member.id)} className="max-md:hidden">
          {seeAs}
        </Button>
      ) : null}
      <span className="w-badge max-md:w-auto max-md:min-w-0 max-md:flex-1">
        <Select label={`Role of ${member.name}`} options={OPTIONS} value={member.role as Role} disabled={!canChange} onChange={(role) => void onRole(member.id, role)} />
      </span>
      {/* One width for "Leave" and "Remove", so the role selects line up. */}
      <Button variant="danger" className="w-18 px-0 max-md:hidden" disabled={!canChange} onClick={ask}>
        {leave}
      </Button>
      <Popover
        open={more}
        onClose={() => setMore(false)}
        align="right"
        rootClassName="md:hidden"
        className="w-badge"
        trigger={<Button variant="quiet" icon={Ellipsis} aria-label={`More for ${member.name}`} aria-haspopup="true" aria-expanded={more} onClick={() => setMore(!more)} />}
      >
        <div className="flex flex-col">
          {seeAs ? (
            <Button
              variant="ghost"
              onClick={() => {
                setMore(false);
                void switchTo.run(member.id);
              }}
              className="justify-start"
            >
              {seeAs}
            </Button>
          ) : null}
          <Button variant="danger" disabled={!canChange} onClick={ask} className="justify-start">
            {leave}
          </Button>
        </div>
      </Popover>
      <Modal open={asking} onClose={() => setAsking(false)} title={member.is_you ? "Leave the team?" : `Remove ${member.name}?`}>
        <p className="text-base text-secondary">
          {member.is_you ? "You are signed out and lose the team's private businesses." : "They are signed out and lose the team's private businesses."} <span className="text-critical">This cannot be undone.</span>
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
      {switchTo.error ? <p role="alert" className="w-full text-dense text-critical">{switchTo.error.detail}</p> : null}
    </li>
  );
}
