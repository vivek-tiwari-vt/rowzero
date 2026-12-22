"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useMemo, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { SidePanel } from "@/components/shell/SidePanel";
import { useWords } from "@/components/shell/useWords";
import { LoadError } from "@/components/ui/LoadError";
import { Note } from "@/components/ui/Note";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { Question } from "@/components/workflows/Question";
import { useOpenInAddress } from "@/hooks/useAddress";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useInsights } from "@/hooks/useInsights";
import { useRules, useSaveMode, useSetStop } from "@/hooks/useRules";
import { useStoppedSince, useWorkflows } from "@/hooks/useWorkflows";
import type { AutomationCreate, AutomationRule, Me, WorkflowRun, WorkspaceDetail, WorkspaceSummary } from "@/lib/api/types";
import { CEILING_USD, fixOrders, primaryOf, titleFor, weekWords } from "@/lib/automations/limit";
import { choicesFor, examplesFor, startCondition } from "@/lib/automations/rules";
import { pageAt, withBusiness } from "@/lib/pages";
import { refusal } from "@/lib/roles";
import { dayTime } from "@/lib/when";
import { questionOf } from "@/lib/workflows/facts";
import { findRun, KIND_WORDS, resultOf } from "@/lib/workflows/run";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { HowMuch, type Choice } from "./HowMuch";
import { Jobs, RUN_PANEL } from "./Jobs";
import { RuleForm } from "./RuleForm";
import { Rules } from "./Rules";
import { StopControl } from "./StopControl";

const PAGE = pageAt("/app/automations");

/** Automations: what it does by itself, and when it asks. */
export function AutomationsScreen() {
  const { activeSlug, detail, workspaces, error, refresh } = useWorkspace();
  const { data: me } = useAccount();
  const { state } = useStream();
  const workspace = workspaces.find((one) => one.slug === activeSlug);
  if (!detail || !workspace) {
    return (
      <PageColumn>
        <PageHeader title={PAGE.name} question={PAGE.question} />
        {error ? (
          <LoadError error={error} onRetry={refresh} />
        ) : (
          // The page's three parts by name, each about as tall as what comes.
          <>
            <Section title="How much may it do alone?">
              <Skeleton className="h-control" />
              <Skeleton className="h-band" />
              <Skeleton className="h-band" />
            </Section>
            <Section title="Your rules">
              <Skeleton className="h-band" />
            </Section>
            <Section title="Whole jobs it does from start to finish">
              <Skeleton className="h-band" />
              <Skeleton className="h-band" />
            </Section>
          </>
        )}
      </PageColumn>
    );
  }
  return <Automations key={activeSlug} detail={detail} workspace={workspace} me={me} newest={state.decisions[0]?.id ?? ""} live={state.runs} />;
}

interface Props {
  detail: WorkspaceDetail;
  workspace: WorkspaceSummary;
  me: Me | null;
  /** The newest order's id, to ask for the figures again. */
  newest: string;
  live: Readonly<Record<string, WorkflowRun>>;
}

// Memoised: the stream changes many times a second, and only these two of its values matter here.
const Automations = memo(function Automations({ detail, workspace, me, newest, live }: Props) {
  const slug = workspace.slug;
  const { refresh, refreshWorkspaces } = useWorkspace();
  const words = useWords();
  const router = useRouter();
  const { insights, error: insightsError, reload } = useInsights(slug, newest);
  const rules = useRules(slug, newest);
  // The address is the only record of the opened run, so a link to it works every time.
  const [opened, setOpened] = useOpenInAddress("run");
  const runHref = (ref: string | null) => withBusiness(ref ? `/app/automations?run=${ref}` : "/app/automations", slug);
  // The address does not change for the run that is already open, so a second click brings it into view itself.
  const reveal = (ref: string | null) => {
    if (ref !== opened) return;
    const panel = document.getElementById(RUN_PANEL);
    panel?.scrollIntoView({ block: "nearest" });
    panel?.focus({ preventScroll: true });
  };
  const open = (ref: string | null) => {
    reveal(ref);
    setOpened(ref, isLost());
  };
  const workflows = useWorkflows(slug, live, opened);
  /** The address names a run that is not there, so no run is open. */
  const isLost = () => opened !== null && workflows.runs !== null && !findRun(workflows.runs, opened);
  const [page, focusSoon] = useFocusSoon<HTMLDivElement>();
  const [writing, setWriting] = useState<{ id: string | null; start: AutomationCreate; key: number } | null>(null);

  const saved: Choice = { mode: detail.policy.execution_mode, limit: Math.min(CEILING_USD, detail.policy.auto_approve_max_cost_usd) };
  const [draft, setDraft] = useState<Choice | null>(null);
  const choice = draft ?? saved;
  const isChanged = choice.mode !== saved.mode || (choice.mode === "autonomous" && choice.limit !== saved.limit);
  const save = useSaveMode(slug, () => Promise.all([refresh(), refreshWorkspaces()]));

  const orders = useMemo(() => (insights ? fixOrders(insights.points) : null), [insights]);
  const names = useMemo(() => new Map((insights?.points ?? []).map((p) => [p.decision_id, p.external_row_id])), [insights]);
  const choices = useMemo(() => choicesFor(words, Object.keys(detail.policy.class_definitions), detail.schema_profile.columns, [detail.policy.target_column, detail.policy.regression_column]), [words, detail]);
  const [now] = useState(() => Date.now());

  const waiting = workflows.runs?.find((run) => run.status === "needs_you");
  // Kept after the answer, so what it led to is said where the question stood.
  const [answered, setAnswered] = useState<string | null>(null);
  const done = !waiting && answered ? workflows.runs?.find((run) => run.id === answered) : undefined;
  const question = waiting ? questionOf(waiting, words) : null;
  const primary = primaryOf({ isWriting: writing !== null, hasQuestion: question !== null, isChanged });
  const why = refusal(me, "change_rules");
  const since = useStoppedSince(slug, workspace.is_stopped);
  const toggle = useSetStop(slug, refreshWorkspaces);
  const policy = { isStopped: workspace.is_stopped, mode: saved.mode, hasStartRules: rules.rules?.some((r) => r.is_enabled && r.outcome === "start_fix") ?? false };
  const week = weekWords({ ...policy, orders, now, noun: words.noun });
  const meaning = workspace.is_stopped
    ? `Stopped${since ? ` since ${dayTime(since)}` : ""}. Messages that wait go out when you start again.`
    : "If you stop: nothing starts and nothing is sent. Messages that wait go out when you start again.";

  const write = (rule: AutomationRule | null, start?: AutomationCreate) => {
    rules.save.reset();
    const fresh: AutomationCreate = { conditions: [startCondition(choices[0])], outcome: "ask_person", is_enabled: true };
    setWriting((before) => ({ id: rule?.id ?? null, start: rule ? { conditions: rule.conditions, outcome: rule.outcome, is_enabled: rule.is_enabled } : (start ?? fresh), key: (before?.key ?? 0) + 1 }));
  };

  // Where the reader is: in the run they are watching, else first on the page.
  const isInRun = opened !== null && workflows.runs !== null && waiting !== undefined && findRun(workflows.runs, opened) === waiting;
  const asked =
    waiting && question ? (
      <div id="question" tabIndex={-1}>
        <Question
          job={KIND_WORDS[waiting.kind].name}
          question={question}
          isPrimary={primary === "question"}
          pending={workflows.answer.pending}
          why={refusal(me, KIND_WORDS[waiting.kind].permission)}
          yesWhy={workspace.is_stopped ? "Start again first: nothing starts while everything is stopped." : null}
          error={workflows.answer.error?.detail ?? null}
          onAnswer={(go) => {
            setAnswered(waiting.id);
            void workflows.answer.run(waiting.id, go).then((run) => run && focusSoon(isInRun ? `#${RUN_PANEL}` : "#answered"));
          }}
        />
      </div>
    ) : done && done !== findRun(workflows.runs ?? [], opened ?? "") ? (
      <div id="answered" tabIndex={-1}>
        <Note role="status" title={KIND_WORDS[done.kind].name}>
          {done.status === "running" ? "Going on now." : done.status === "stopped" ? "Not done: the run was ended and nothing more happens." : `${resultOf(done)}.`}{" "}
          <Link className="text-accent-text underline" href={runHref(done.id)} replace={opened !== null && !isLost()} scroll={false} onClick={() => reveal(done.id)}>
            See the run
          </Link>
        </Note>
      </div>
    ) : null;

  return (
    <SidePanel
      open={writing !== null}
      onClose={() => setWriting(null)}
      title={writing?.id ? "Change the rule" : "Add a rule"}
      panel={
        writing ? (
          <RuleForm
            key={writing.key}
            slug={slug}
            start={writing.start}
            isChange={writing.id !== null}
            isStopped={workspace.is_stopped}
            choices={choices}
            names={names}
            words={words}
            onSave={(body) =>
              void rules.save.run(body, writing.id).then((ok) => {
                if (!ok) return;
                setWriting(null);
                focusSoon("[data-add-rule]");
              })
            }
            pending={rules.save.pending}
            error={rules.save.error?.detail ?? null}
          />
        ) : null
      }
    >
      <div ref={page} className="contents">
        <PageColumn>
          <div className="flex flex-col gap-2">
            <PageHeader
              title={titleFor({ ...policy, limit: saved.limit })}
              question={PAGE.question}
              actions={
                <div className="flex items-center gap-4">
                  <StopControl isStopped={workspace.is_stopped} disabled={why !== null} pending={toggle.pending} onToggle={() => void toggle.run(!workspace.is_stopped)} />
                  <ExplainSwitch />
                </div>
              }
            />
            {week !== null ? <p className="num min-h-6 text-base text-primary">{week}</p> : null}
            <p className="max-w-prose text-dense text-secondary">{why ?? meaning}</p>
            {toggle.error ? <p role="alert" className="text-dense text-critical">{toggle.error.detail}</p> : null}
          </div>
          {isInRun ? null : asked}
          {insightsError && !insights ? <LoadError error={insightsError} onRetry={reload} /> : null}
          <HowMuch
            saved={saved}
            choice={choice}
            onChoose={setDraft}
            orders={orders}
            names={names}
            words={words}
            hasFailed={insightsError !== null && !insights}
            onSave={() =>
              void save.run({ execution_mode: choice.mode, auto_approve_max_cost_usd: choice.limit }).then((ok) => {
                if (!ok) return;
                setDraft(null);
                focusSoon('[aria-label="How much it may do alone"] [aria-pressed=true]'); // its button is gone
              })
            }
            onOpen={(id) => router.push(withBusiness(`/app/orders?order=${id}`, slug))}
            isPrimary={primary === "limit"}
            isChanged={isChanged}
            pending={save.pending}
            error={save.error?.detail ?? null}
            why={why}
            hasRules={rules.rules?.some((r) => r.is_enabled) ?? false}
            isDemo={!workspace.is_yours}
          />
          <Rules rules={rules} words={words} examples={examplesFor(choices, detail.policy.safe_classes)} why={why} onWrite={write} />
          <Jobs workflows={workflows} words={words} me={me} isDemo={!workspace.is_yours} opened={opened} asks={question?.title ?? null} asked={isInRun ? asked : null} onOpen={open} />
        </PageColumn>
      </div>
    </SidePanel>
  );
});
