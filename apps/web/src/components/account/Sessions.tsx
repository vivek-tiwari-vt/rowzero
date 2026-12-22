"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useSessions } from "@/hooks/useSessions";
import { dayTime } from "@/lib/when";

export function Sessions() {
  const sessions = useSessions();
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  const [done, setDone] = useState("");
  // The pressed button goes with its row, so the focus moves to the sentence that says what happened.
  const end = (ask: Promise<unknown>, said: string) =>
    void ask.then((ok) => {
      if (!ok) return;
      setDone(said);
      focusSoon("[data-done]");
    });
  return (
    <Section title="Where you are signed in">
      <div ref={box} className="flex flex-col gap-4">
        <p data-done role="status" tabIndex={-1} className="text-dense text-secondary empty:sr-only">
          {done}
        </p>
        {sessions.error ? <ErrorNote error={sessions.error} /> : null}
        {sessions.end.error ? <ErrorNote error={sessions.end.error} /> : null}
        {!sessions.data && sessions.loading ? <Skeleton className="h-toast" /> : null}
        <ul>
          {sessions.data?.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center gap-4 border-t py-2 first:border-t-0">
              <div className="min-w-0 flex-1">
                <p className="break-words text-base text-primary">
                  {session.device}
                  {session.is_current ? <span className="ml-2 text-dense text-muted">This one</span> : null}
                </p>
                <p className="num text-dense text-muted">Last used {dayTime(session.last_seen_at)}</p>
              </div>
              {session.is_current ? null : (
                <Button variant="ghost" pending={sessions.end.pending} onClick={() => end(sessions.endOne(session.id), `Signed out: ${session.device}.`)}>
                  Sign out there
                </Button>
              )}
            </li>
          ))}
        </ul>
        {(sessions.data?.length ?? 0) > 1 ? (
          <Button variant="quiet" pending={sessions.end.pending} onClick={() => end(sessions.endOthers(), "Signed out everywhere else.")} className="self-start">
            Sign out everywhere else
          </Button>
        ) : null}
      </div>
    </Section>
  );
}
