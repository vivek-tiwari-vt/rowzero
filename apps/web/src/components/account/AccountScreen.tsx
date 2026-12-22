"use client";

import { GuestWhy } from "@/components/shell/GuestWhy";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { pageAt } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { DeleteAccount } from "./DeleteAccount";
import { MutedKinds } from "./MutedKinds";
import { Password } from "./Password";
import { Profile } from "./Profile";
import { Sessions } from "./Sessions";

export function AccountScreen() {
  const { data: me } = useAccount();
  const page = pageAt("/app/account");
  return (
    <PageColumn isNarrow={page.narrow}>
      <PageHeader title={page.name} question={page.question} />
      {me?.user ? (
        <>
          <Profile key={me.user.id} user={me.user} />
          <MutedKinds muted={me.user.muted_kinds} />
          {me.team?.is_demo ? (
            <Section title="Password">
              <p className="text-base text-secondary">People in a sample team have no password, and the team is removed after a day.</p>
            </Section>
          ) : (
            <Password />
          )}
          <Sessions />
          {me.team?.is_demo ? null : <DeleteAccount />}
        </>
      ) : (
        <GuestWhy />
      )}
      <Section title="Theme" line="Light or dark, remembered in this browser.">
        <span className="-ml-3 self-start">
          <ThemeToggle named />
        </span>
      </Section>
    </PageColumn>
  );
}
