"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

/** The one time an invite link is shown. */
export function InviteLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/join/${encodeURIComponent(token)}`;
  return (
    <div className="flex max-w-modal items-center gap-2">
      <Input readOnly value={link} aria-label="Invite link" onFocus={(event) => event.target.select()} />
      <Button variant="quiet" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => undefined)}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
