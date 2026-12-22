"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Section } from "@/components/ui/Section";
import { useDeleteAccount } from "@/hooks/useAuth";
import { useFieldErrors } from "@/hooks/useFieldErrors";

export function DeleteAccount() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const remove = useDeleteAccount();
  const { errors, check, onInput } = useFieldErrors({ password: "password" });
  return (
    <Section title="Delete my account" line="Removes your account and sessions. If you are the last person in the team, the team and its private businesses go with it.">
      <Button variant="danger" onClick={() => setOpen(true)} className="-ml-3 self-start">
        Delete my account
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <form
          noValidate
          onInput={onInput}
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const value = check(event.currentTarget);
            if (value && (await remove.run(value("password")))) router.push("/app");
          }}
        >
          <p className="text-base text-critical">This cannot be undone.</p>
          <Field label="Your password" name="password" type="password" autoComplete="current-password" required error={errors.password} />
          {remove.error ? <ErrorNote error={remove.error} /> : null}
          <Button type="submit" variant="primary" pending={remove.pending}>
            Delete for good
          </Button>
        </form>
      </Modal>
    </Section>
  );
}
