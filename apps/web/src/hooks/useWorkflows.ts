import { useEffect, useMemo, useRef, useState } from "react";
import { answerRun, changeWorkflow, getWorkflowRun, listActivity, listWorkflowRuns, listWorkflows, runWorkflow } from "@/lib/api/client";
import type { Workflow, WorkflowRun, WorkflowUpdate } from "@/lib/api/types";
import { findRun, mergeRuns, withChange } from "@/lib/workflows/run";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useLater } from "./useWorkspaceStream";

const POLL_MS = 3000;

/**
 * The whole jobs of `slug` and their runs, newest first. Steps arrive live as `workflow_step` events (`live`);
 * while a run is at work the list is also asked for every 3 s. `opened` is a run's id or trace id from a link.
 */
export function useWorkflows(slug: string, live: Readonly<Record<string, WorkflowRun>>, opened: string | null) {
  const published = useRef(live);
  useEffect(() => {
    published.current = live;
  }, [live]);
  const load = useLoad(async () => {
    // What had been published when this was asked: the answer is newer than all of it.
    const seen = published.current;
    return { slug, seen, jobs: await listWorkflows(slug), runs: await listWorkflowRuns(slug) };
  }, slug);
  const { reload, set } = load;
  const data = load.data?.slug === slug ? load.data : null;
  /** A linked run that is older than the newest 50. */
  const [linked, setLinked] = useState<WorkflowRun | null>(null);
  const runs = useMemo(() => {
    const mine = Object.fromEntries(Object.entries(live).filter(([, run]) => run.workspace_slug === slug));
    const extra = linked?.workspace_slug === slug && !data?.runs.some((r) => r.id === linked.id) ? [linked] : [];
    return data ? mergeRuns([...data.runs, ...extra], mine, data.seen) : null;
  }, [data, live, linked, slug]);

  const later = useLater();
  const atWork = runs?.some((run) => run.status === "running") ?? false;
  useEffect(() => {
    if (atWork) later(POLL_MS, () => void reload(), true);
    // A failed ask changes only `load.error`, and the asking goes on.
  }, [atWork, data, load.error, later, reload]);

  const missing = opened && runs && !findRun(runs, opened) ? opened : null;
  useEffect(() => {
    // A trace id is not a run's id: then nothing is found, and the page says so.
    if (missing) void getWorkflowRun(missing).then(setLinked, () => undefined);
  }, [missing]);

  const keep = (run: WorkflowRun, seen = published.current) => {
    set((held) => held && { ...held, seen: { ...held.seen, [run.id]: seen[run.id] }, runs: [run, ...held.runs.filter((r) => r.id !== run.id)] });
  };
  const start = useAction(async (kind: string, only?: { job?: string; target?: string }) => {
    const run = await runWorkflow(slug, kind, only);
    // The new run had no published copy when it was asked for: any that has come since is newer.
    keep(run, {});
    void reload();
    return run;
  });
  const answer = useAction(async (id: string, go: boolean) => {
    const seen = published.current;
    const run = await answerRun(id, go);
    keep(run, seen);
    void reload();
    return run;
  });
  const change = useAction(async (kind: Workflow["kind"], body: WorkflowUpdate) => {
    // Shown, and built on by the next change, before the answer comes.
    set((held) => held && { ...held, jobs: withChange(held.jobs, kind, body) });
    try {
      await changeWorkflow(slug, kind, body);
    } catch (caught) {
      await reload();
      throw caught;
    }
    return true;
  });

  return { jobs: data?.jobs ?? null, runs, error: load.error, reload, start, answer, change };
}

/** When everything was stopped, from the record; the business itself does not say. */
export function useStoppedSince(slug: string, isStopped: boolean) {
  const load = useLoad(async () => ({ slug, at: isStopped ? ((await listActivity(slug, ["stop_pressed"])).items[0]?.created_at ?? null) : null }), `${slug}|${isStopped}`);
  return isStopped && load.data?.slug === slug ? load.data.at : null;
}

/**
 * Brings the returned element into view each time `key` names something new, and moves focus to it.
 */
export function useReveal<T extends HTMLElement>(key: string | null) {
  const ref = useRef<T>(null);
  const shown = useRef<string | null>(null);
  // Every commit: the element may arrive some renders after its key, once the run is loaded.
  useEffect(() => {
    if (!key) shown.current = null;
    if (!key || shown.current === key || !ref.current) return;
    shown.current = key;
    ref.current.scrollIntoView({ block: "nearest" });
    ref.current.focus({ preventScroll: true });
  });
  return ref;
}
