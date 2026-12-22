import Link from "next/link";
import type { ReactNode } from "react";

/** A narrow column on the calm ground, shared by signing in, signing up and joining. */
export function AuthPage({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-form flex-col justify-center gap-6 px-4 py-8">
      <Link href="/" className="self-start text-title font-semibold text-primary">
        RowZero
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-hero font-medium text-primary">{title}</h1>
        <p className="text-base text-secondary">{lead}</p>
      </div>
      {children}
    </main>
  );
}
