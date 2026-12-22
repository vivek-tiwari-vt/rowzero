"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useFieldErrors } from "@/hooks/useFieldErrors";

export function TeamName({ name, canChange, pending, onRename }: { name: string; canChange: boolean; pending: boolean; onRename: (name: string) => unknown }) {
  const id = useId();
  const { errors, check, onInput } = useFieldErrors({ team: "team" });
  return (
    <form
      noValidate
      onInput={onInput}
      className="flex max-w-form flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        const value = check(event.currentTarget);
        if (value) void onRename(value("team"));
      }}
    >
      <label htmlFor={id} className="text-base font-medium text-primary">
        Team name
      </label>
      {/* The button stands beside the box itself, so a message under them does not push it down. */}
      <div className="flex items-center gap-2">
        <Input id={id} name="team" autoComplete="organization" defaultValue={name} key={name} required maxLength={60} disabled={!canChange} aria-invalid={errors.team ? true : undefined} aria-describedby={errors.team ? `${id}-note` : undefined} />
        <Button type="submit" variant="quiet" pending={pending} disabled={!canChange}>
          Rename
        </Button>
      </div>
      {errors.team ? (
        <p role="alert" id={`${id}-note`} className="text-dense text-critical">
          {errors.team}
        </p>
      ) : null}
    </form>
  );
}
