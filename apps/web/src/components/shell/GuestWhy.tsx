"use client";

import Link from "next/link";
import { TryTeam } from "./TryTeam";

/** What a guest sees where an account is needed: why it helps, and the ways in. Never a wall around the demo. */
export function GuestWhy() {
  return (
    <section className="flex flex-col items-start gap-4">
      <p className="max-w-prose text-base text-secondary">
        With an account your own data is private, people join your team by link, and each gets a role: an admin does everything, an approver approves and corrects, a viewer only looks.
      </p>
      <TryTeam variant="primary" />
      <p className="text-base text-secondary">
        <Link href="/signup" className="text-accent-text underline">
          Create an account
        </Link>{" "}
        or{" "}
        <Link href="/signin" className="text-accent-text underline">
          sign in
        </Link>
        .
      </p>
    </section>
  );
}
