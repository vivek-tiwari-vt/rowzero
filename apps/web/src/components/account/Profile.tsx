"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { useUpdateProfile } from "@/hooks/useAuth";
import type { Me } from "@/lib/api/types";
import { fieldError, formError } from "@/lib/fieldError";

export function Profile({ user }: { user: NonNullable<Me["user"]> }) {
  const [name, setName] = useState(user.name);
  const update = useUpdateProfile();
  const refused = formError(update.error, ["name"]);
  const changed = name.trim() !== "" && name !== user.name;
  return (
    <form
      className="flex max-w-form flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) void update.run({ name });
      }}
    >
      <h2 className="text-title font-medium text-primary">My details</h2>
      <Field label="Your name" name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={60} error={fieldError(update.error?.detail, "name")} />
      <Field label="Email" name="email" type="email" autoComplete="email" value={user.email} readOnly hint="The email address cannot be changed." />
      {refused ? <ErrorNote error={refused} /> : null}
      <Button type="submit" variant={changed ? "primary" : "quiet"} disabled={!changed} pending={update.pending} className="self-start">
        Save
      </Button>
    </form>
  );
}
