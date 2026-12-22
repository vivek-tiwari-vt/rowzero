/** The API writes a refused field as "name: message; other: message", in the validator's words. These are ours. */
const PLAIN: Record<string, string> = {
  name: "Write a name, up to 60 characters.",
  team_name: "Write a team name, up to 60 characters.",
  email: "Write the whole address, like name@shop.com.",
  password: "Use 10 to 200 characters.",
  current_password: "Write your current password.",
  new_password: "Use 10 to 200 characters.",
};

/** What to say under one field, or null when it was not refused. */
export function fieldError(detail: string | undefined, field: string): string | null {
  return detail?.split("; ").some((entry) => entry.startsWith(`${field}: `)) ? (PLAIN[field] ?? "Check this field.") : null;
}

/** The error to show for the whole form: none when a field already says it. */
export const formError = <E extends { detail: string }>(error: E | null, fields: readonly string[]): E | null =>
  error && fields.some((field) => fieldError(error.detail, field)) ? null : error;
