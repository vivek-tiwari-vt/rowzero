import { Activity, Ban, Check, CircleDashed, Clock, TriangleAlert } from "lucide-react";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { Num } from "@/components/ui/Num";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Tile } from "@/components/ui/Tile";
import { cn } from "@/lib/cn";
import { integer, ms, usd } from "@/lib/format";
import { score, type ArenaLane, type LaneView } from "@/lib/arena";
import { cssVar } from "@/lib/palette";
import { LaneDot } from "./LaneDot";

const STATUS: Record<LaneView["kind"], { label: string; tone: ChipTone; icon: typeof Check }> = {
  idle: { label: "Not run", tone: "muted", icon: CircleDashed },
  waiting: { label: "Waiting", tone: "muted", icon: Clock },
  running: { label: "Running", tone: "accent", icon: Activity },
  done: { label: "Done", tone: "safe", icon: Check },
  skipped: { label: "Skipped", tone: "warn", icon: Ban },
  stopped: { label: "Did not finish", tone: "warn", icon: TriangleAlert },
};

function Figure({ label, children, className }: { label: string; children: string | null; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <dt className="text-dense text-muted">{label}</dt>
      <dd className={cn("min-w-0 break-words", children === null ? "text-dense text-muted" : "num text-title text-primary")}>{children ?? "not measured"}</dd>
    </div>
  );
}

interface Props {
  lane: ArenaLane;
  name: string;
  description: string;
  view: LaneView;
  /** This lane has the highest net saved: its figure is the screen's one `display` figure. */
  best: boolean;
}

/** One lane: its colour, name, status and, once the summary is in, the four figures. A skipped lane says the API's reason. */
export function LaneTile({ lane, name, description, view, best }: Props) {
  const { label, tone, icon } = STATUS[view.kind];
  const text = view.kind === "skipped" ? view.detail : view.kind === "done" && view.metrics.detail ? view.metrics.detail : description;
  const net = view.kind === "done" ? view.metrics.net_saved_usd : null;
  const lead =
    view.kind === "skipped" && lane === "csv_prompt_llm" ? (
      <span aria-hidden className="size-2 shrink-0 rounded-full border" style={{ borderColor: cssVar("accent-nebius") }} />
    ) : (
      <LaneDot lane={lane} />
    );
  return (
    <Tile lead={lead} title={name} action={<Chip tone={tone} icon={icon}>{label}</Chip>}>
      <p className="text-dense text-secondary">{text}</p>
      {view.kind === "running" ? (
        <div className="flex items-center gap-3">
          <ProgressBar value={view.total ? view.done / view.total : 0} label={`${name} progress`} className="flex-1" />
          <Num className="shrink-0 text-dense text-secondary">
            {integer(view.done)} of {integer(view.total)}
          </Num>
        </div>
      ) : null}
      {view.kind === "done" ? (
        <dl className="flex flex-col gap-3 pt-3">
          <div className="flex flex-col gap-1">
            <dt className="text-dense text-muted">Net saved</dt>
            <dd className={cn("flex h-bar min-w-0 items-end break-words", net === null ? "text-dense text-muted" : cn("num font-semibold", best ? "text-display text-primary" : "text-figure text-primary"))}>
              {net === null ? "not measured" : usd(net)}
            </dd>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Figure label="Macro-F1">{view.metrics.macro_f1 === null ? null : score(view.metrics.macro_f1)}</Figure>
            <Figure label="False alarms">{view.metrics.false_alarms === null ? null : integer(view.metrics.false_alarms)}</Figure>
            <Figure label="P95 per row">{view.metrics.p95_latency_ms === null ? null : ms(view.metrics.p95_latency_ms)}</Figure>
          </div>
        </dl>
      ) : null}
    </Tile>
  );
}
