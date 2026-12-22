import * as api from "@/lib/api/client";
import type { Role, Team } from "@/lib/api/types";
import { useAccount } from "@/state/account";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";

export function useTeam() {
  const team = useLoad(api.getTeam);
  const { reload: reloadAccount } = useAccount();
  const change = useAction(async (call: () => Promise<Team>) => {
    const next = await call();
    team.set(next);
    // Leaving, your own role and the team's name all change who is asking.
    await reloadAccount();
    return next;
  });
  const invite = useAction(async (role: Role) => {
    const created = await api.createInvite(role);
    await team.reload();
    return created;
  });
  return {
    ...team,
    invite,
    change: { pending: change.pending, error: change.error },
    rename: (name: string) => change.run(() => api.renameTeam(name)),
    withdraw: (id: string) => change.run(() => api.withdrawInvite(id)),
    changeRole: (memberId: string, role: Role) => change.run(() => api.changeRole(memberId, role)),
    remove: (memberId: string) => change.run(() => api.removeMember(memberId)),
  };
}
