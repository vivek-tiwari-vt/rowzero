"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { IconSwap } from "@/components/ui/IconSwap";
import { Modal } from "@/components/ui/Modal";
import { API_BASE } from "@/lib/api/url";

/** The access key, shown this once. It is never stored in the browser. */
export function KeyDialog({ slug, accessKey, isWaiting, onClose }: { slug: string; accessKey: string | null; isWaiting: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const address = accessKey ? new URL(`${API_BASE}/own-ai/${slug}/ask`, window.location.origin).href : "";
  return (
    <Modal
      open={accessKey !== null}
      onClose={() => {
        setCopied(false);
        onClose();
      }}
      title="Your new access key"
    >
      <div className="flex flex-col items-start gap-3">
        <p className="text-base">For programs that call it. It is shown this once.</p>
        {isWaiting ? <p className="text-base text-warn">It opens to users once its answers were checked on the machine. That takes a few minutes.</p> : null}
        <code className="w-full break-all rounded-md bg-subtle p-3 text-dense">{accessKey}</code>
        <Button
          variant="quiet"
          onClick={() => void navigator.clipboard.writeText(accessKey ?? "").then(() => setCopied(true))}
        >
          <IconSwap from={Copy} to={Check} swapped={copied} />
          {copied ? "Copied" : "Copy"}
        </Button>
        <p className="text-base font-medium">A call from a program</p>
        <pre className="w-full whitespace-pre-wrap break-all rounded-md bg-subtle p-3 text-micro">
          {`curl -X POST ${address} \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"question": "Why was I charged twice?"}'`}
        </pre>
      </div>
    </Modal>
  );
}
