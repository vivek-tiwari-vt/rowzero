/** Why a button is shown disabled for this role (docs/03 3.3). The API refuses as well. */

import type { Me, Permission } from "./api/types.ts";

export const ROLE_NAMES = { admin: "Admin", approver: "Approver", viewer: "Viewer" } as const;

export const ROLE_MAY = {
  admin: "Everything",
  approver: "Approve, decline and correct",
  viewer: "Look only",
} as const;

/** Null when allowed. */
export function refusal(me: Pick<Me, "can" | "user"> | null, permission: Permission): string | null {
  if (!me || me.can.includes(permission)) return null;
  const needed = permission === "approve" ? "Approver" : "Admin";
  const own = me.user ? `Your role is ${ROLE_NAMES[me.user.role]}.` : "Sign in to a team first.";
  return `This needs the ${needed} role. ${own}`;
}
