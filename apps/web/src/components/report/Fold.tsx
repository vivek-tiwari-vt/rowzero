"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Disclosure } from "@/components/ui/Disclosure";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";

/** A closed line that opens in place. What it holds is built when first opened. */
export function Fold({ label, children, isHeading = false }: { label: string; children: ReactNode; isHeading?: boolean }) {
  const Head = isHeading ? "h3" : "div";
  const [open, setOpen] = useState(false);
  const [built, setBuilt] = useState(false);
  const id = useId();
  return (
    <div>
      <Head>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setOpen(!open);
            setBuilt(true);
          }}
          className="flex min-h-touch w-full items-center justify-between gap-2 text-left text-base font-medium"
        >
          {label}
          <Icon as={ChevronRight} className={cn("text-muted transition-transform", open && "rotate-90")} />
        </button>
      </Head>
      <Disclosure open={open} id={id}>
        {built ? <div className="pb-2 pt-1">{children}</div> : null}
      </Disclosure>
    </div>
  );
}
