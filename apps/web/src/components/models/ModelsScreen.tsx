"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { memo, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { useWords } from "@/components/shell/useWords";
import { Button } from "@/components/ui/Button";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useModels } from "@/hooks/useModels";
import { useWorkflows } from "@/hooks/useWorkflows";
import type { GoLive, Me, WorkflowRun, WorkspaceDetail, WorkspaceSummary } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { boardKey, builtInOf, candidateOf, isAnswering, isWorthPutting, jobTitle, primaryOf, titleOf } from "@/lib/models/board";
import { pageAt, withBusiness } from "@/lib/pages";
import { refusal } from "@/lib/roles";
import { isOpen, KIND_WORDS } from "@/lib/workflows/run";
import { useAccount } from "@/state/account";
import { useHealth } from "@/state/health";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { BudgetView } from "./BudgetView";
import { BudgetWaiting } from "./BudgetWaiting";
import { DataView, DataWaiting } from "./DataView";
import { JobsWaiting } from "./JobsWaiting";
import { JobView } from "./JobView";
import { Overview } from "./Overview";
import { RUN_ON, RunOn } from "./RunOn";

const PAGE = pageAt("/app/models");
const TABS = [
  { value: "models", label: "The models" },
  { value: "data", label: "The data" },
  { value: "budget", label: "Spend a budget" },
] as const;

// Where the title will stand: one line of it, three on a phone.
const TITLE_WAITING = (
  <>
    <span className="sr-only">{PAGE.name}</span>
    {["", "md:hidden", "md:hidden"].map((only, line) => (
      <span key={line} aria-hidden className={cn("wait-in inline-block w-full rounded-sm bg-subtle", only)}>
        &nbsp;
      </span>
    ))}
  </>
);

type View = (typeof TABS)[number]["value"];
const viewOf = (asked: string | null): View => TABS.find((tab) => tab.value === asked)?.value ?? "models";

/** The model workshop: who decides, how good it is, and whether it can be made better. */
export function ModelsScreen() {
  const { activeSlug, detail, workspaces, error, refresh } = useWorkspace();
  const { data: me } = useAccount();
  const { state } = useStream();
  const view = viewOf(useSearchParams().get("view"));
  const workspace = workspaces.find((one) => one.slug === activeSlug);
  if (!detail || !workspace) {
    return (
      <PageColumn>
        {error ? (
          <>
            <PageHeader title={PAGE.name} question={PAGE.question} />
            <LoadError error={error} onRetry={refresh} />
          </>
        ) : (
          <>
            <div className="flex flex-col gap-3">
              <PageHeader title={TITLE_WAITING} question={PAGE.question} actions={<ExplainSwitch />} />
              {view === "budget" ? null : (
                <Button className="self-start" disabled>
                  Make a better one
                </Button>
              )}
            </div>
            <Tabs label="Parts of the workshop" items={TABS} value={view} onChange={() => undefined} />
            {view === "models" ? <JobsWaiting columns={3} /> : view === "data" ? <DataWaiting /> : <BudgetWaiting />}
          </>
        )}
      </PageColumn>
    );
  }
  return <Workshop key={activeSlug} detail={detail} workspace={workspace} me={me} live={state.runs} />;
}

interface Props {
  detail: WorkspaceDetail;
  workspace: WorkspaceSummary;
  me: Me | null;
  live: Readonly<Record<string, WorkflowRun>>;
}

// Memoised: the stream changes many times a second, and only its runs matter here.
const Workshop = memo(function Workshop({ detail, workspace, me, live }: Props) {
  const slug = workspace.slug;
  const words = useWords();
  const router = useRouter();
  const params = useSearchParams();
  const { health, error: healthError } = useHealth();
  const builtIn = builtInOf(health?.gpu_worker.engine_used);
  const workflows = useWorkflows(slug, live, null);
  const runs = workflows.runs ?? [];
  // A run that moves on can add models and data, so both are asked again.
  const signal = runs.map((run) => `${run.id} ${run.status}`).join();
  const { models, error, reload, goLive } = useModels(slug, signal);
  const [done, setDone] = useState<GoLive | null>(null);
  const [page, focusSoon] = useFocusSoon<HTMLDivElement>();

  const href = (query: string) => withBusiness(`/app/models${query}`, slug);
  const view = viewOf(params.get("view"));
  const board = view === "models" ? models?.boards.find((one) => boardKey(one) === params.get("job")) : undefined;

  const unfinished = runs.find(isOpen);
  // Each view shows its own job in full; another one that is open is only linked to.
  const isOwn = (run: WorkflowRun) => run.kind === (view === "budget" ? "clear_queue" : "improve_models");
  const shownRun = unfinished && isOwn(unfinished) ? unfinished : runs.find((run) => run.id === workflows.start.data?.id && isOwn(run));
  const elsewhere = unfinished && !isOwn(unfinished) ? unfinished : undefined;
  const candidate = board ? candidateOf(board) : null;
  const primary = primaryOf({
    view: board ? "job" : view,
    hasQuestion: shownRun?.status === "needs_you",
    isRunning: shownRun?.status === "running",
    canGoLive: candidate !== null && isWorthPutting(candidate) && refusal(me, "train_models") === null,
  });
  const busy = unfinished ? (unfinished.status === "running" ? "Another job is running; wait for it to finish." : "Another job waits for your answer first.") : null;
  const whyMake = refusal(me, "train_models") ?? busy;
  // Refused usually means another run is on: read the list again so that it is shown.
  const start = async (kind: string, only?: { job: string; target: string }) => {
    if (await workflows.start.run(kind, only)) focusSoon(`#${RUN_ON}`);
    else await workflows.reload();
  };
  const make = (only?: { job: string; target: string }) => void start("improve_models", only);
  const queue = workflows.jobs?.find((job) => job.kind === "clear_queue");

  const startFixes = async (budget: number) => {
    if (!queue) return;
    if (budget !== queue.settings.budget_usd && !(await workflows.change.run("clear_queue", { is_on: queue.is_on, settings: { ...queue.settings, budget_usd: budget } }))) return;
    await start("clear_queue");
  };
  const put = async (body: GoLive) => {
    setDone(null);
    if (await goLive.run(body)) setDone(body);
  };
  const failed = workflows.start.error ?? workflows.change.error;
  // The title and the cards say who does each job and how well: they wait until all that has answered or failed.
  const isSettled = Boolean((models || error) && (workflows.runs || workflows.error) && (health || healthError));
  const problem = models?.boards.find((one) => one.job === "problem");
  const title = !isSettled ? TITLE_WAITING : !models ? PAGE.name : board ? jobTitle(board, runs, builtIn, words) : titleOf(problem, runs, builtIn, words);
  // Said only where the job the title talks about has the built-in model doing it.
  const titled = board ?? problem;
  const usesStandIn = builtIn === "stand_in" && titled !== undefined && isAnswering(titled.job) && !titled.live_id;
  // A job that may finish alone still asks unless every model it judged is better, and while everything is stopped.
  const isFinishing = workflows.jobs?.find((job) => job.kind === "improve_models")?.settings.finish_alone && !workspace.is_stopped;
  const waiting = <JobsWaiting columns={detail.policy.regression_column ? 3 : 2} />;

  return (
    <PageColumn>
      <div ref={page} className="contents">
      <div className="flex flex-col gap-3">
        <PageHeader title={title} question={PAGE.question} actions={<ExplainSwitch />} />
        {isSettled && usesStandIn ? <p className="text-base text-warn">A simple stand-in is running, not NVIDIA&apos;s model.</p> : null}
        {view === "budget" ? null : (
          <div className="flex flex-col items-start gap-1">
            <Button variant={primary === "make" ? "primary" : "quiet"} pending={workflows.start.pending} disabled={whyMake !== null} onClick={() => make(board ? { job: board.job, target: board.target } : undefined)}>
              Make a better one
            </Button>
            <p className="max-w-prose text-dense text-secondary">
              {whyMake ??
                (board?.job === "new_kind"
                  ? `For this job only: cleans the ${words.noun.many}, tries three kinds of model by hiding one problem at a time, and asks you before anything changes.`
                  : `${board ? "For this job only: cleans" : "Cleans"} the ${words.noun.many}, makes extra examples, ${board ? "tries several kinds of model" : "trains up to 9 kinds of model"}, lets them sit an exam none has seen, and ${
                      isFinishing ? "puts them to work without asking if every one it judged is better. Otherwise it asks you first." : "asks you before anything changes."
                    }`)}
            </p>
          </div>
        )}
        {failed && view !== "budget" ? <p role="alert" className="text-dense text-critical">{failed.detail}</p> : null}
        {elsewhere ? (
          <Link className="hit self-start text-base text-accent-text underline" href={withBusiness(`/app/automations?run=${elsewhere.id}`, slug)}>
            {`${KIND_WORDS[elsewhere.kind].name} ${elsewhere.status === "running" ? "is running" : "waits for your answer"}`}
          </Link>
        ) : null}
      </div>
      <Tabs label="Parts of the workshop" items={TABS} value={view} onChange={(next) => router.replace(href(next === "models" ? "" : `?view=${next}`), { scroll: false })} />
      {shownRun ? <RunOn run={shownRun} answer={workflows.answer} onAnswered={() => focusSoon(`#${RUN_ON}`)} words={words} me={me} isStopped={workspace.is_stopped} /> : null}
      <div role="tabpanel" className="flex min-w-0 flex-col gap-12">
      {view === "data" ? (
        <DataView slug={slug} signal={signal} words={words} classes={Object.keys(detail.policy.class_definitions)} safe={detail.policy.safe_classes} boards={models?.boards ?? []} />
      ) : view === "budget" ? (
        refusal(me, "approve") ? (
          <p className="text-base text-secondary">{refusal(me, "approve")}</p>
        ) : !queue ? (
          workflows.error ? (
            <LoadError error={workflows.error} onRetry={workflows.reload} />
          ) : (
            <BudgetWaiting />
          )
        ) : (
          <BudgetView
            slug={slug}
            words={words}
            saved={queue.settings.budget_usd}
            waiting={workspace.waiting}
            isAlone={queue.settings.finish_alone}
            onStart={(budget) => void startFixes(budget)}
            isPrimary={primary === "start"}
            pending={workflows.start.pending || workflows.change.pending}
            why={refusal(me, "approve") ?? busy ?? (workspace.is_stopped ? "Everything is stopped: nothing starts." : null)}
            whyChange={refusal(me, "change_rules")}
            error={failed?.detail ?? null}
          />
        )
      ) : error && !models ? (
        <LoadError error={error} onRetry={reload} />
      ) : !models || !isSettled ? (
        waiting
      ) : (
        <>
          {params.get("job") ? (
            <Link className="hit self-start text-base text-accent-text underline" href={href("")} replace>
              All jobs
            </Link>
          ) : null}
          {board ? (
            <JobView
              key={boardKey(board)}
              slug={slug}
              board={board}
              boards={models.boards}
              columns={detail.schema_profile.columns}
              runs={runs}
              outcomes={[detail.policy.target_column, detail.policy.regression_column, board.target]}
              words={words}
              isStopped={workspace.is_stopped}
              builtIn={builtIn}
              isPrimary={primary === "live"}
              onPut={(body) => void put(body)}
              done={done && `${done.job}:${done.target}` === boardKey(board) ? done : null}
              pending={goLive.pending}
              error={goLive.error?.detail ?? null}
              why={refusal(me, "train_models")}
              ordersHref={withBusiness("/app/orders", slug)}
            />
          ) : (
            <Overview models={models} runs={runs} words={words} builtIn={builtIn} hrefOf={(key) => href(`?job=${encodeURIComponent(key)}`)} onLearn={(target) => make({ job: "column", target })} why={whyMake} />
          )}
        </>
      )}
      </div>
      </div>
    </PageColumn>
  );
});
