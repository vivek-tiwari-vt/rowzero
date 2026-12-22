"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Modal } from "@/components/ui/Modal";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAnswer } from "@/hooks/useAnswer";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useInsights } from "@/hooks/useInsights";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useOrderContext } from "@/hooks/useOrderContext";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { Decision, WorkspaceSummary } from "@/lib/api/types";
import { LIST_ITEM } from "@/lib/motion";
import { orderWhen } from "@/lib/orders/describe";
import { learnt } from "@/lib/orders/learnt";
import { heldOrder, nextWaiting, waits } from "@/lib/orders/queue";
import { pageAt, withBusiness } from "@/lib/pages";
import { refusal } from "@/lib/roles";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { InboxItem } from "./InboxItem";
import { Waiting } from "./Waiting";

/** Needs your OK: the list of what waits, and the chosen one beside it. */
export function InboxScreen() {
  const { activeSlug } = useWorkspace();
  return <Inbox key={activeSlug} slug={activeSlug} />;
}

function Inbox({ slug }: { slug: string }) {
  const { state } = useStream();
  const { workspaces } = useWorkspace();
  const { data: me } = useAccount();
  const { insights, error: insightsError, reload } = useInsights(slug, state.decisions[0]?.id);
  const context = useOrderContext(insights);
  const { answer, teach } = useAnswer();
  const wide = useMinWidth(768);
  /** A link from an order's panel names it. */
  const asked = useSearchParams().get("order");
  const [selectedId, setSelected] = useState<string | null>(asked);
  const [sheet, setSheet] = useState(false);
  const [decliningId, setDeclining] = useState<string | null>(null);
  /** The order approved here, while its button still draws the check. */
  const [sentId, setSent] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [content, focusSoon] = useFocusSoon<HTMLDivElement>();

  const page = pageAt("/app/inbox");
  const workspace = workspaces.find((candidate) => candidate.slug === slug);
  const waiting = state.decisions.filter(waits);
  const selected = heldOrder(state.decisions, selectedId);
  // Held from the moment it is shown, so what arrives later never takes its place under the person's eyes.
  if (selected && selected.id !== selectedId) setSelected(selected.id);
  // Counted when the server's number or the loaded list changes: an answer changes the list's statuses first.
  const [counted, setCounted] = useState<{ from?: WorkspaceSummary; loaded: number; older: number }>({ loaded: 0, older: 0 });
  if (counted.from !== workspace || counted.loaded !== state.decisions.length) {
    setCounted({ from: workspace, loaded: state.decisions.length, older: Math.max(0, (workspace?.waiting ?? 0) - waiting.length) });
  }
  const older = state.complete ? 0 : counted.older;
  const refused = refusal(me, "approve");

  const choose = (id: string) => {
    setSelected(id);
    setDeclining(null);
    setSent(null);
    answer.reset();
    setSheet(true);
  };
  const move = (step: 1 | -1) => {
    const next = selected && nextWaiting(state.decisions, selected.id, step);
    if (next) choose(next);
  };
  const advance = (from: string) => {
    const next = nextWaiting(state.decisions, from, 1) ?? nextWaiting(state.decisions, from, -1);
    // Unless the person has chosen another one meanwhile.
    setSelected((now) => (now === from ? next : now));
    setSent(null);
    setSheet(false);
    focusSoon("[data-detail]");
  };
  const decide = async (order: Decision, approve: boolean, label = "") => {
    if (answer.pending || refused || !context || !waits(order)) return;
    setSent(approve ? order.id : null);
    if (!(await answer.run(order.id, approve))) return setSent(null);
    setDone(`${approve ? "Approved" : "Declined"}: ${orderWhen(context.words, order)}.`);
    setDeclining(null);
    teach.reset();
    // A yes moves on when the check is drawn; without motion nothing is drawn, so at once.
    if (!approve || window.matchMedia("(prefers-reduced-motion: reduce)").matches) advance(order.id);
    if (label) await teach.run(order.id, label);
  };
  /** A key may decide only about an order that is in front of the person. */
  const inFront = (order: Decision) => (wide || sheet) && waits(order) && document.querySelectorAll("dialog[open]").length === (wide ? 0 : 1);
  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    a: (event) => {
      if (event.repeat || !selected?.recommended_action || !inFront(selected)) return;
      if (decliningId !== selected.id && !workspace?.is_stopped) void decide(selected, true);
    },
    d: () => {
      if (!selected || refused || !waits(selected)) return;
      setDeclining(selected.id);
      setSheet(true);
    },
  });

  const detail =
    selected && context ? (
      <Waiting
        key={selected.id}
        order={selected}
        context={context}
        refused={refused}
        stopped={workspace?.is_stopped ?? false}
        pending={answer.pending}
        error={answer.error}
        declining={decliningId === selected.id}
        onDeclining={(on) => setDeclining(on ? selected.id : null)}
        approved={sentId === selected.id && !waits(selected)}
        onNext={() => advance(selected.id)}
        onApprove={() => void decide(selected, true)}
        onDecline={(label) => void decide(selected, false, label)}
      />
    ) : null;

  const count = (status: Decision["execution_status"]) => state.decisions.filter((order) => order.execution_status === status).length;

  return (
    <PageColumn>
      <PageHeader title={page.name} question={page.question} actions={<ExplainSwitch />} />
      <div ref={content} tabIndex={-1} className="flex flex-col gap-4">
        <div aria-live="polite" className="flex flex-col gap-1 text-dense text-secondary">
          {done ? <p>{done}</p> : null}
          {teach.data ? <p>{learnt(teach.data)}</p> : null}
          {teach.error ? <ErrorNote error={teach.error} /> : null}
          {waiting.length > 0 ? (
            <p>
              {waiting.length} {waiting.length === 1 ? "waits" : "wait"} for you.
              {older > 0 ? ` ${older} more from earlier ${older === 1 ? "is" : "are"} not loaded here.` : ""}
            </p>
          ) : null}
        </div>
        {insightsError && !insights ? (
          <div className="flex flex-col items-start gap-2">
            <ErrorNote error={insightsError} />
            <Button variant="quiet" onClick={reload}>
              Try again
            </Button>
          </div>
        ) : null}
        {!context || (!selected && !state.complete && state.decisions.length === 0) ? (
          <Skeleton className="h-band" />
        ) : !selected ? (
          <EmptyState
            message={
              older > 0
                ? `${older} from earlier still ${older === 1 ? "waits, and is" : "wait, and are"} not loaded here.`
                : `Nothing waits for you. Among the ${state.decisions.length} newest ${context.words.noun.many}: ${count("auto_executed")} started a fix alone, ${count("approved")} approved, ${count("declined")} declined.`
            }
            action={
              <Link href={withBusiness("/app/orders", slug)} className="lone-link">
                See all {context.words.noun.many}
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-3">
            <ul className="gutter flex min-w-0 flex-col overflow-y-auto md:max-h-notify">
              <AnimatePresence initial={false}>
                {waiting.map((order) => (
                  <motion.li key={order.id} {...LIST_ITEM} className="border-b last:border-b-0">
                    <InboxItem order={order} context={context} chosen={wide && order.id === selected.id} onChoose={() => choose(order.id)} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {wide ? (
              <div data-detail tabIndex={-1} className="min-w-0 md:col-span-2">
                {detail}
              </div>
            ) : null}
          </div>
        )}
      </div>
      {wide ? null : (
        <Modal open={sheet && detail !== null} onClose={() => setSheet(false)} title={page.name} isSheet>
          {sheet ? detail : null}
        </Modal>
      )}
    </PageColumn>
  );
}
