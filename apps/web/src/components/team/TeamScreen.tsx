"use client";

import { GuestWhy } from "@/components/shell/GuestWhy";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { pageAt } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { Members } from "./Members";

export function TeamScreen() {
  const { data: me } = useAccount();
  const page = pageAt("/app/team");
  return (
    <PageColumn isNarrow={page.narrow}>
      <PageHeader title={page.name} question={page.question} />
      {me?.user ? <Members /> : <GuestWhy />}
    </PageColumn>
  );
}
