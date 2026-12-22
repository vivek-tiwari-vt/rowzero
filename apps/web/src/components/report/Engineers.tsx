"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";

/** Technical names and query texts live behind this (docs/03 1.2.5). */
export function Engineers({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button className="-ml-3" aria-expanded={open} onClick={() => setOpen(!open)}>
        For engineers
      </Button>
      <Disclosure open={open}>{children}</Disclosure>
    </div>
  );
}
