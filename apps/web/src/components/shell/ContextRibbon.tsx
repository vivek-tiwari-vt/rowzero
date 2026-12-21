"use client";

import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";

/** One dismissible line on `/`: what the page is, and the one key worth knowing. */
export function ContextRibbon() {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(false);
  if (pathname !== "/" || dismissed) return null;
  return (
    <div className="hidden h-row items-center justify-between gap-4 border-b bg-panel px-4 text-dense text-secondary md:flex">
      <p>
        A live risk desk for tabular data: rows stream in, the model scores them, and each risky row carries a priced rescue. Press{" "}
        <Kbd>B</Kbd> to inject a drift burst.
      </p>
      <Button variant="ghost" icon={X} aria-label="Dismiss" onClick={() => setDismissed(true)} />
    </div>
  );
}
