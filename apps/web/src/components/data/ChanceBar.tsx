import { cssVar, type SeriesKey } from "@/lib/palette";

interface Props {
  /** The problem in plain words. */
  name: string;
  /** The whole name, when `name` is the short one. */
  full?: string;
  share: number;
  color: SeriesKey;
  /** The share before a change, left as an outline. */
  before?: number;
}

/** A problem, its dot, a 3 px bar and "91 in 100". */
export function ChanceBar({ name, full = name, share, color, before }: Props) {
  const count = Math.round(share * 100);
  return (
    <span className="flex w-full min-w-0 flex-col gap-1">
      <span className="flex min-w-0 items-center gap-2 text-dense">
        <span aria-hidden className="size-dot shrink-0 rounded-full" style={{ background: cssVar(color) }} />
        <span className="truncate text-primary" title={full}>
          {name}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <span aria-hidden className="relative h-1 min-w-0 flex-1 rounded-sm bg-subtle">
          <span className="move absolute inset-y-0 left-0 rounded-sm" style={{ width: `${count}%`, background: cssVar(color) }} />
          {before === undefined ? null : <span className="absolute -inset-y-0.5 left-0 rounded-sm border border-muted" style={{ width: `${Math.round(before * 100)}%` }} />}
        </span>
        <span className="num shrink-0 whitespace-nowrap text-micro text-muted">{count} in 100</span>
      </span>
    </span>
  );
}
