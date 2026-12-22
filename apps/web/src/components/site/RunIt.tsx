"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { IconSwap } from "@/components/ui/IconSwap";

const COMMANDS = "make verify-phase0\nmake seed-check\nmake dev";

/** The three commands, with a button that copies them. */
export function RunIt() {
  const [isCopied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-start gap-3">
      <pre className="min-w-0 flex-1 overflow-x-auto font-mono text-dense">{COMMANDS}</pre>
      <Button variant="quiet" onClick={() => void navigator.clipboard?.writeText(COMMANDS).then(() => setCopied(true), () => undefined)}>
        <IconSwap from={Copy} to={Check} swapped={isCopied} />
        {isCopied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
