"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { Section } from "@/components/ui/Section";
import { useUpdateProfile } from "@/hooks/useAuth";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import type { Me } from "@/lib/api/types";
import { fieldError, formError } from "@/lib/fieldError";

export function Profile({ user }: { user: NonNullable<Me["user"]> }) {
  const [name, setName] = useState(user.name);
  const update = useUpdateProfile();
  const { errors, check, onInput } = useFieldErrors({ name: "name" });
  const refused = formError(update.error, ["name"]);
  const changed = name.trim() !== "" && name !== user.name;
  return (
    <Section title="My details">
      <form
        noValidate
        onInput={onInput}
        className="flex max-w-form flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (check(event.currentTarget) && changed) void update.run({ name });
        }}
      >
        <Field label="Your name" name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={60} error={errors.name ?? fieldError(update.error?.detail, "name")} />
        <Field label="Email" name="email" type="email" autoComplete="email" value={user.email} readOnly hint="The email address cannot be changed." />
        {refused ? <ErrorNote error={refused} /> : null}
        <Button type="submit" variant={changed ? "primary" : "quiet"} disabled={!changed && name === user.name} pending={update.pending} className="self-start">
          Save
        </Button>
      </form>
    </Section>
  );
}
