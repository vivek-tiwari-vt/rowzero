"use client";

import { NoFigures } from "@/components/site/NoFigures";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import { useBuiltWith } from "@/hooks/useFront";
import { appInfo, STATE_WORDS } from "@/lib/apps/apps";
import { engineState } from "@/lib/engine";

/** How many apps and parts the API lists (services/connectors/status.py): the rows held while it loads. */
const ROWS = 13;
const row = "flex min-h-control items-center justify-between gap-2 border-b text-dense";

/** NVIDIA and Nebius by name, and every part and app in the state the API gives it now. */
export function BuiltWith() {
  const built = useBuiltWith("fintech_checkout");
  const used = built.data?.health?.gpu_worker?.engine_used;
  const engine = used ? engineState(used) : null;
  return (
    <Section title="Built with NVIDIA and Nebius" line="Made to check orders with an NVIDIA tabular model, write with NVIDIA Nemotron on Nebius Token Factory, and train on a Nebius GPU. This is what is on now.">
      {built.error && !built.data ? (
        <NoFigures onRetry={built.reload} />
      ) : (
        <div className="needs-script flex flex-col gap-2">
          <p className="min-h-6 text-dense text-secondary">
            {engine ? `The model checking orders now: ${used === "cpu-dev-fallback" ? "a simple stand-in, not NVIDIA's model" : engine.label}.` : ""}
          </p>
          <ul className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
            {built.data ? null : Array.from({ length: ROWS }, (_, index) => (
              <li key={index} className={row}>
                <Skeleton />
              </li>
            ))}
            {built.data?.apps.map((app) => (
              <li key={app.app} className={row}>
                <span className="min-w-0 break-words">{appInfo(app.app).name}</span>
                <span className="flex shrink-0 items-center gap-2 text-secondary">
                  <StatusDot state={app.state === "ready" ? "safe" : app.state === "failing" ? "critical" : "hollow"} />
                  {STATE_WORDS[app.state]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
