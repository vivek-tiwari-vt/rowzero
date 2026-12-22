"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useDeleteAccount } from "@/hooks/useAuth";

export function DeleteAccount() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const remove = useDeleteAccount();
  return (
    <section className="flex flex-col items-start gap-3">
      <h2 className="text-title font-medium text-primary">Delete my account</h2>
      <p className="max-w-prose text-base text-secondary">
        Removes your account and sessions. If you are the last person in the team, the team and its private businesses go with it. This cannot be undone.
      </p>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await remove.run(String(new FormData(event.currentTarget).get("password")))) router.push("/app");
          }}
        >
          <Field label="Your password" name="password" type="password" autoComplete="current-password" required />
          {remove.error ? <ErrorNote error={remove.error} /> : null}
          <Button type="submit" variant="primary" pending={remove.pending}>
            Delete for good
          </Button>
        </form>
      </Modal>
    </section>
  );
}
