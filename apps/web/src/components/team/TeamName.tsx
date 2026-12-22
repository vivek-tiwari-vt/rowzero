"use client";

import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";

export function TeamName({ name, canChange, pending, onRename }: { name: string; canChange: boolean; pending: boolean; onRename: (name: string) => unknown }) {
  return (
    <form
      className="flex max-w-form items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onRename(String(new FormData(event.currentTarget).get("team")));
      }}
    >
      <div className="min-w-0 flex-1">
        <Field label="Team name" name="team" autoComplete="organization" defaultValue={name} key={name} required maxLength={60} disabled={!canChange} />
      </div>
      <Button type="submit" variant="quiet" pending={pending} disabled={!canChange}>
        Rename
      </Button>
    </form>
  );
}
