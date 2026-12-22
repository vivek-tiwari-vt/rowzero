import { useEffect } from "react";
import {
  addExamples,
  answerRun,
  changeExample,
  claimOwnModel,
  copyOwnAi,
  createOwnAi,
  estimateOwnAi,
  gatherExamples,
  getOwnAi,
  getSpending,
  getWorkflowRun,
  listExamAnswers,
  listExamples,
  listOwnAi,
  openOwnAi,
  removeExample,
  removeOwnAi,
  sleepOwnAi,
  stopAllSpending,
  trainOwnAi,
  wakeOwnAi,
} from "@/lib/api/client";
import { EXAM_MOST } from "@/lib/own-ai/exam";
import type { ExampleChange, Gather, OwnAiCreate, OwnAiOut, TrainChoices, WorkflowRun } from "@/lib/api/types";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useLater } from "./useWorkspaceStream";

const POLL_MS = 3000;

/** Asks again every few seconds while something is really running. */
function usePoll(isBusy: boolean, reload: () => Promise<void>, data: unknown, error: unknown) {
  const later = useLater();
  useEffect(() => {
    if (isBusy) later(POLL_MS, () => void reload(), true);
    // Each answer restarts the wait. A failed ask changes only `error`, and the asking goes on.
  }, [isBusy, data, error, later, reload]);
}

export interface Loaded {
  own: OwnAiOut;
  /** Its newest training, if it has had one. */
  run: WorkflowRun | null;
}

const withRun = async (own: OwnAiOut): Promise<Loaded> => ({ own, run: own.run_id ? await getWorkflowRun(own.run_id) : null });
const isMoving = ({ own, run }: Loaded) => run?.status === "running" || own.awake === "waking";

/** A business's own AIs, each with what the summary does not say. */
export function useOwnList(slug: string) {
  const load = useLoad(async () => ({ slug, all: await Promise.all((await listOwnAi(slug)).map(async (one) => withRun(await getOwnAi(one.id)))) }), slug);
  const all = load.data?.slug === slug ? load.data.all : null;
  const isBusy = all?.some(isMoving) ?? false;
  const paid = useSpending(all?.map((one) => `${one.own.awake} ${one.run?.status}`).join() ?? "", isBusy, load.reload);
  usePoll(isBusy || paid.isPaying, load.reload, load.data, load.error);
  const create = useAction((body: OwnAiCreate) => createOwnAi(slug, body));
  return { all, error: load.error, reload: load.reload, create, paid };
}

export function useOwnAi(id: string) {
  const load = useLoad(async () => withRun(await getOwnAi(id)), id);
  const data = load.data?.own.id === id ? load.data : null;
  const { reload } = load;
  const isBusy = data ? isMoving(data) : false;
  const paid = useSpending(`${data?.own.awake} ${data?.run?.status}`, isBusy, reload);
  const reloadPaid = paid.reload;
  // A machine that runs can change the AI by itself: its check opens the model, or idleness puts it to sleep.
  usePoll(isBusy || paid.isPaying, reload, load.data, load.error);
  const after = async <T,>(done: Promise<T>) => {
    // A refusal usually means something else has moved on, so it is read again either way.
    try {
      return await done;
    } finally {
      await Promise.all([reload(), reloadPaid()]);
    }
  };
  return {
    paid,
    data,
    error: load.error,
    reload,
    copy: useAction(() => copyOwnAi(id)),
    remove: useAction(async () => {
      await removeOwnAi(id);
      return true;
    }),
    add: useAction((rows: { question: string; answer: string }[]) => after(addExamples(id, rows))),
    gather: useAction((body: Partial<Gather> & Pick<Gather, "source">) => after(gatherExamples(id, body))),
    change: useAction((exampleId: string, body: ExampleChange) => after(changeExample(exampleId, body))),
    drop: useAction((exampleId: string) =>
      after(removeExample(exampleId).then(() => true)),
    ),
    train: useAction((body: TrainChoices & { approved_limit_usd: number; read_licence: boolean }) => after(trainOwnAi(id, body))),
    answer: useAction((runId: string, go: boolean, limit?: number) => after(answerRun(runId, go, limit))),
    /** The answer carries the access key, once. It is kept only until the dialog is closed. */
    open: useAction(async (modelId: string) => ({ ...(await after(openOwnAi(id, modelId))), modelId })),
    sleep: useAction(() => after(sleepOwnAi(id))),
    wake: useAction(() => after(wakeOwnAi(id))),
  };
}

export type OwnActions = ReturnType<typeof useOwnAi>;

/** The first `limit` examples. Asked again when `signal` changes. */
export function useExamples(id: string, limit: number, signal: string) {
  const load = useLoad(async () => ({ id, page: await listExamples(id, 0, limit) }), `${id} ${limit} ${signal}`);
  return { page: load.data?.id === id ? load.data.page : null, error: load.error, reload: load.reload };
}

/** What one model answered on the exam, all of it, so that what is said of it holds for the whole exam. */
export function useExamAnswers(id: string, modelId: string) {
  const load = useLoad(async () => ({ modelId, rows: await listExamAnswers(id, modelId, EXAM_MOST) }), modelId);
  return { rows: load.data?.modelId === modelId ? load.data.rows : null, error: load.error, reload: load.reload };
}

/** What these choices would cost. `choices` null asks nothing; `signal` changes when the examples do.
 * The last amount stays while a new one is asked for, marked stale, so nothing jumps and nobody can press it. */
export function useEstimate(id: string, choices: TrainChoices | null, signal: string) {
  const key = JSON.stringify([id, choices, signal]);
  const load = useLoad(async () => ({ key, estimate: choices ? await estimateOwnAi(id, choices) : null }), key);
  return { estimate: choices ? (load.data?.estimate ?? null) : null, isStale: load.data?.key !== key, error: load.error, reload: load.reload };
}

/** What training from each of these models would cost, by name. The last answers stay, marked stale, while new ones are asked for. */
export function useEstimates(id: string, bases: readonly string[], rounds: number, written: number, signal: string) {
  const key = JSON.stringify([id, bases, rounds, written, signal]);
  const one = (base: string) => estimateOwnAi(id, { ways: ["trained"], base, rounds, written_examples: written, gpu: null }).catch(() => null);
  const load = useLoad(async () => ({ key, all: Object.fromEntries(await Promise.all(bases.map(async (base) => [base, await one(base)] as const))) }), key);
  return { estimates: load.data?.all ?? null, isStale: load.data?.key !== key };
}

export function useClaim() {
  return useAction((modelId: string, text: string) => claimOwnModel(modelId, text));
}

/** What is paid for. A machine is rented and released by the server on its own, so it is asked again while a job is
 * at work or a machine runs, and whenever `signal` changes. `onStopped` reads again what the machines served. */
function useSpending(signal: string, isBusy: boolean, onStopped: () => Promise<void>) {
  const load = useLoad(getSpending, signal);
  const isPaying = (load.data?.running.length ?? 0) > 0;
  usePoll(isBusy || isPaying, load.reload, load.data, load.error);
  const stop = useAction(async () => {
    try {
      const spending = await stopAllSpending();
      load.set(spending);
      return spending;
    } finally {
      await onStopped();
    }
  });
  return { spending: load.data, failed: load.error !== null, isPaying, reload: load.reload, stop };
}

export type Paid = ReturnType<typeof useSpending>;
