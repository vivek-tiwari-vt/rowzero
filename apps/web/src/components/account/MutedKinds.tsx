"use client";

import { Checkbox } from "@/components/ui/Checkbox";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useUpdateProfile } from "@/hooks/useAuth";
import { NOTIFY_KINDS, kindName } from "@/lib/activity";

/** Which kinds of news ring the bell. A change is saved as it is made. */
export function MutedKinds({ muted }: { muted: readonly string[] }) {
  const update = useUpdateProfile();
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-title font-medium text-primary">Notifications</h2>
        <p className="text-dense text-secondary">Tell me when:</p>
      </div>
      <ul className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
        {NOTIFY_KINDS.map((kind) => (
          <li key={kind}>
            <Checkbox
              checked={!muted.includes(kind)}
              disabled={update.pending}
              onChange={(wanted) => void update.run({ muted_kinds: wanted ? muted.filter((other) => other !== kind) : [...muted, kind] })}
            >
              {kindName(kind)}
            </Checkbox>
          </li>
        ))}
      </ul>
      {update.error ? <ErrorNote error={update.error} /> : null}
    </section>
  );
}
