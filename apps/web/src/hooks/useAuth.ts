import * as api from "@/lib/api/client";
import type { Me } from "@/lib/api/types";
import { useAccount } from "@/state/account";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";

/** One action that answers with who is asking now, and tells the whole app. */
function useMe<A extends unknown[]>(call: (...args: A) => Promise<Me>) {
  const { set } = useAccount();
  return useAction(async (...args: A) => {
    const me = await call(...args);
    set(me);
    return me;
  });
}

export const useSignIn = () => useMe(api.signIn);
export const useSignUp = () => useMe(api.signUp);
export const useJoin = () => useMe(api.joinTeam);
export const useTryTeam = () => useMe(api.tryTeam);
export const useSwitchMember = () => useMe(api.switchMember);
export const useSignOut = () => useMe(api.signOut);
export const useUpdateProfile = () => useMe(api.updateProfile);
export const useChangePassword = () => useMe(api.changePassword);
export const useDeleteAccount = () => useMe(api.deleteAccount);
export const useInvitePreview = (token: string) => useLoad(() => api.getInvite(token), token);
