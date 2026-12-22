"use client";

import { CardRow } from "@/components/ui/CardRow";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Section } from "@/components/ui/Section";
import { useUpdateProfile } from "@/hooks/useAuth";
import { NOTIFY_GROUPS, setMuted } from "@/lib/activity";
import { NotifyGroup } from "./NotifyGroup";

/** Which kinds of news ring the bell. A change is saved as it is made. */
export function MutedKinds({ muted }: { muted: readonly string[] }) {
  const update = useUpdateProfile();
  const set = (kinds: readonly string[], wanted: boolean) => void update.run({ muted_kinds: setMuted(muted, kinds, wanted) });
  return (
    <Section title="Notifications" line="Choose what you are told about.">
      <CardRow>
        {NOTIFY_GROUPS.map((group) => (
          <NotifyGroup key={group.name} group={group} muted={muted} disabled={update.pending} onSet={set} />
        ))}
      </CardRow>
      {update.error ? <ErrorNote error={update.error} /> : null}
    </Section>
  );
}
