"use client";

import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useSessions } from "@/hooks/useSessions";
import { dayTime } from "@/lib/when";

export function Sessions() {
  const sessions = useSessions();
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-title font-medium text-primary">Where you are signed in</h2>
      {sessions.error ? <ErrorNote error={sessions.error} /> : null}
      {sessions.end.error ? <ErrorNote error={sessions.end.error} /> : null}
      {!sessions.data && sessions.loading ? <Skeleton className="h-toast" /> : null}
      <ul>
        {sessions.data?.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center gap-4 border-t py-2">
            <div className="min-w-0 flex-1">
              <p className="break-words text-base text-primary">
                {session.device}
                {session.is_current ? <span className="ml-2 text-dense text-muted">This one</span> : null}
              </p>
              <p className="num text-dense text-muted">Last used {dayTime(session.last_seen_at)}</p>
            </div>
            {session.is_current ? null : (
              <Button variant="ghost" pending={sessions.end.pending} onClick={() => void sessions.endOne(session.id)}>
                Sign out there
              </Button>
            )}
          </li>
        ))}
      </ul>
      {(sessions.data?.length ?? 0) > 1 ? (
        <Button variant="quiet" pending={sessions.end.pending} onClick={() => void sessions.endOthers()} className="self-start">
          Sign out everywhere else
        </Button>
      ) : null}
    </section>
  );
}
