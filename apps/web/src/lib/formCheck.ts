/** What a form says about a field, in place of the browser's own bubble. */

export type FieldKind = "name" | "team" | "email" | "password" | "newPassword";

const EMPTY: Record<FieldKind, string> = {
  name: "Enter your name.",
  team: "Enter a team name.",
  email: "Enter your email address.",
  password: "Enter your password.",
  newPassword: "Choose a password.",
};

export function fieldProblem(kind: FieldKind, value: string): string | null {
  if (value.trim() === "") return EMPTY[kind];
  if (kind === "email" && !/^[^\s@]+@[^\s@]+$/.test(value.trim())) return "Enter an email address, like name@example.com.";
  if (kind === "newPassword" && value.length < 10) return "Use at least 10 characters.";
  return null;
}

/** The wrong fields, in the order the fields were given: the first key is the one to focus. */
export function formProblems(fields: Readonly<Record<string, FieldKind>>, value: (name: string) => string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([name, kind]) => {
      const problem = fieldProblem(kind, value(name));
      return problem ? [[name, problem]] : [];
    }),
  );
}
