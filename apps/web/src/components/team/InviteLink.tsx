"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { IconSwap } from "@/components/ui/IconSwap";
import { Input } from "@/components/ui/Input";

/** The one time an invite link is shown. */
export function InviteLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/join/${encodeURIComponent(token)}`;
  return (
    <div className="flex max-w-modal items-center gap-2">
      <p className="sr-only">Your invite link is ready.</p>
      <Input readOnly value={link} aria-label="Invite link" onFocus={(event) => event.target.select()} />
      <Button variant="quiet" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => undefined)}>
        <IconSwap from={Copy} to={Check} swapped={copied} />
        {/* Both words hold the place, so the button is as wide as the longer one. */}
        <span className="grid">
          {["Copy", "Copied"].map((word) => {
            const shown = copied === (word === "Copied");
            return (
              <span key={word} aria-hidden={!shown} className="icon-swap col-start-1 row-start-1" data-active={shown}>
                {word}
              </span>
            );
          })}
        </span>
      </Button>
    </div>
  );
}
