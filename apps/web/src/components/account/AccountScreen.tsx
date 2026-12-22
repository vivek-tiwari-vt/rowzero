"use client";

import { GuestWhy } from "@/components/shell/GuestWhy";
import { PageHeader } from "@/components/shell/PageHeader";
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
    <div className="mx-auto flex w-full max-w-page flex-col gap-8 p-4 md:p-8">
      <PageHeader title={page.name} question={page.question} />
      {me?.user ? (
        <>
          <Profile key={me.user.id} user={me.user} />
          <MutedKinds muted={me.user.muted_kinds} />
          {me.team?.is_demo ? (
            <p className="text-base text-secondary">People in a sample team have no password, and the team is removed after a day.</p>
          ) : (
            <Password />
          )}
          <Sessions />
          {me.team?.is_demo ? null : <DeleteAccount />}
        </>
      ) : (
        <GuestWhy />
      )}
    </div>
  );
}
