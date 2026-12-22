"use client";

import { GuestWhy } from "@/components/shell/GuestWhy";
import { PageHeader } from "@/components/shell/PageHeader";
import { pageAt } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { Members } from "./Members";

export function TeamScreen() {
  const { data: me } = useAccount();
  const page = pageAt("/app/team");
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-8 p-4 md:p-8">
      <PageHeader title={page.name} question={page.question} />
      {me?.user ? <Members /> : <GuestWhy />}
    </div>
  );
}
