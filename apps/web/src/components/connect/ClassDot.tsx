import { cssVar } from "@/lib/palette";

/** The colour a class will wear on the workspace. Decorative: the class name beside it is the label. */
export function ClassDot({ token }: { token: string }) {
  return <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: cssVar(token) }} />;
}
