"use client";

import { NoFigures } from "@/components/site/NoFigures";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import { useBuiltWith } from "@/hooks/useFront";
import type { ConnectedApp } from "@/lib/api/types";
import { appInfo, STATE_WORDS } from "@/lib/apps/apps";
import { engineState } from "@/lib/engine";

const GROUPS = [
  { title: "It checks orders", app: "nvidia_tabular", part: "NVIDIA tabular model", line: "Reads one order's values and says how likely each problem is." },
  { title: "It reads and writes", app: "token_factory", part: "NVIDIA Nemotron on Nebius Token Factory", line: "Explains an order in words, builds a screen you ask for and reads a photo of a table." },
  { title: "It trains", app: "nebius_gpu", part: "Nebius GPU", line: "Trains an AI of your own on a rented machine." },
];

function State({ app }: { app: ConnectedApp | undefined }) {
  if (!app) return <Skeleton />;
  return (
    <span className="inline-flex items-center gap-2 text-secondary">
      <StatusDot state={app.state === "ready" ? "safe" : app.state === "failing" ? "critical" : "hollow"} />
      {STATE_WORDS[app.state]}
    </span>
  );
}

/** NVIDIA and Nebius by name, each part in the state the API gives it now, and the outside apps in one line. */
export function BuiltWith() {
  const built = useBuiltWith("fintech_checkout");
  const used = built.data?.health?.gpu_worker?.engine_used;
  const engine = used ? (used === "cpu-dev-fallback" ? "a simple stand-in, not NVIDIA's model" : engineState(used).label) : null;
  const find = (id: string) => built.data?.apps.find((app) => app.app === id);
  const outside = built.data?.apps.filter((app) => app.group === "act") ?? [];
  return (
    <Section title="Built with NVIDIA and Nebius" line="What each part is for, and whether it is on now.">
      {built.error && !built.data ? (
        <NoFigures onRetry={built.reload} />
      ) : (
        <div className="needs-script flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {GROUPS.map(({ title, app, part, line }) => (
              <div key={app} className="flex min-w-0 flex-col gap-2 border-t border-strong pt-3">
                <h3 className="text-title font-semibold">{title}</h3>
                <p className="text-base font-medium">{part}</p>
                <div className="min-h-6 text-dense">
                  <State app={find(app)} />
                </div>
                <p className="text-dense text-secondary">{line}</p>
                {app === "nvidia_tabular" ? <p className="min-h-6 text-dense text-muted">{engine ? `Checking orders now: ${engine}.` : ""}</p> : null}
              </div>
            ))}
          </div>
          <ul aria-label="Outside apps" className="flex min-h-control flex-wrap items-center gap-x-6 gap-y-1 border-t text-dense">
            <li className="font-medium">Outside apps</li>
            {outside.map((app) => (
              <li key={app.app} className="flex flex-wrap items-center gap-2">
                {appInfo(app.app).name}
                <State app={app} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
