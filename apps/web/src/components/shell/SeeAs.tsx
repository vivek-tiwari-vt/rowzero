"use client";

import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useSwitchMember } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useTeam";
import { ROLE_NAMES } from "@/lib/roles";

/** In a sample team only: become another member, to see what their role allows. */
export function SeeAs() {
  const { data, error, loading, reload } = useTeam();
  const change = useSwitchMember();
  return (
    <div className="flex flex-col border-b py-1">
      <p className="px-2 py-1 text-dense text-muted">See it as</p>
      {/* A sample team has three people: their rows are held, so nothing below jumps. */}
      {!data && loading ? [1, 2, 3].map((row) => <Skeleton key={row} className="h-control" />) : null}
      {!data && error ? (
        <>
          <p role="alert" className="px-2 text-dense text-critical">{error.detail}</p>
          <Button variant="ghost" onClick={() => void reload()} className="justify-start px-2">
            Try again
          </Button>
        </>
      ) : null}
      {data?.members.map((member) => (
        <Button key={member.id} variant="ghost" disabled={member.is_you} pending={change.pending} onClick={() => void change.run(member.id)} className="justify-between px-2">
          <span className="min-w-0 truncate">{member.name}</span>
          <span className="text-dense text-muted">{member.is_you ? "You" : ROLE_NAMES[member.role as keyof typeof ROLE_NAMES]}</span>
        </Button>
      ))}
      {change.error ? <p role="alert" className="px-2 text-dense text-critical">{change.error.detail}</p> : null}
    </div>
  );
}
