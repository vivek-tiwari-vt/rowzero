"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Popover } from "@/components/ui/Popover";
import { useSignOut } from "@/hooks/useAuth";
import { ROLE_NAMES } from "@/lib/roles";
import { withBusiness } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useWorkspace } from "@/state/workspace";
import { SeeAs } from "./SeeAs";

const item = "press flex min-h-row items-center rounded-md px-2 text-base text-secondary hover:bg-subtle hover:text-primary max-md:min-h-touch";

/** "Sign in" for a guest; for a member, who they are and where to go. */
export function AccountMenu() {
  const { data: me } = useAccount();
  const [open, setOpen] = useState(false);
  const signOut = useSignOut();
  const { activeSlug } = useWorkspace();
  const user = me?.user;

  if (!user) {
    return (
      <Link href="/signin" className="press group inline-flex min-h-control min-w-control shrink-0 items-center justify-center">
        <span className="inline-flex h-control items-center whitespace-nowrap rounded-md border border-strong px-3 text-base font-medium text-primary group-hover:bg-subtle max-md:h-8">Sign in</span>
      </Link>
    );
  }
  const initials = user.name.split(/\s+/).slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join("");
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      align="right"
      className="w-menu"
      trigger={
        <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)} className="press inline-flex min-h-control min-w-control shrink-0 items-center justify-center rounded-full">
          <span className="sr-only">Account: {user.name}</span>
          <span aria-hidden className="inline-flex size-8 items-center justify-center rounded-full bg-accent-soft text-dense font-semibold text-accent-text">{initials}</span>
        </button>
      }
    >
      <div className="flex flex-col">
        <p className="truncate px-2 pt-2 text-base font-medium text-primary">{user.name}</p>
        <p className="truncate border-b px-2 pb-2 text-dense text-muted">
          {ROLE_NAMES[user.role]} in {me.team?.name}
        </p>
        {me.team?.is_demo ? <SeeAs /> : null}
        <Link href={withBusiness("/app/account", activeSlug)} onClick={() => setOpen(false)} className={item}>
          Your account
        </Link>
        <Link href={withBusiness("/app/team", activeSlug)} onClick={() => setOpen(false)} className={item}>
          Team and roles
        </Link>
        <Button variant="ghost" pending={signOut.pending} onClick={() => void signOut.run()} className="justify-start px-2">
          Sign out
        </Button>
        {signOut.error ? <p role="alert" className="px-2 text-dense text-critical">{signOut.error.detail}</p> : null}
      </div>
    </Popover>
  );
}
