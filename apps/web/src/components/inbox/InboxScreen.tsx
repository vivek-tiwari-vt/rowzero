"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { NewOnes } from "@/components/data/NewOnes";
import { ShowOlder } from "@/components/data/ShowOlder";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Modal } from "@/components/ui/Modal";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAnswer } from "@/hooks/useAnswer";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useHeightLeft } from "@/hooks/useHeightLeft";
import { useInsights } from "@/hooks/useInsights";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useOlderOrders } from "@/hooks/useOlderOrders";
import { useOrder } from "@/hooks/useOrder";
import { useOrderContext } from "@/hooks/useOrderContext";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useWhenSeen } from "@/hooks/useWhenSeen";
import type { ApiError } from "@/lib/api/errors";
import type { Decision } from "@/lib/api/types";
import { LIST_ITEM } from "@/lib/motion";
import { orderWhen } from "@/lib/orders/describe";
import { learnt } from "@/lib/orders/learnt";
import { heldBack } from "@/lib/orders/older";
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
  const [sheet, setSheet] = useState(asked !== null);
  const [seenAsked, setSeenAsked] = useState(asked);
  if (seenAsked !== asked) {
    setSeenAsked(asked);
    if (asked) {
      setSelected(asked);
      setSheet(true);
    }
  }
  const older = useOlderOrders(slug, true);
  const link = useOrder(slug, selectedId);
  /** Why the order asked for is not the one shown. */
  const [missed, setMissed] = useState<ApiError | "gone" | null>(null);
  /** While someone reads further down the list, new ones wait above it. */
  const [heldAt, setHeldAt] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const column = useHeightLeft<HTMLDivElement>(wide);
  const [decliningId, setDeclining] = useState<string | null>(null);
  /** The order approved here, while its button still draws the check. */
  const [sentId, setSent] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [content, focusSoon] = useFocusSoon<HTMLDivElement>();

  const page = pageAt("/app/inbox");
  const workspace = workspaces.find((candidate) => candidate.slug === slug);
  const loaded = older.orders;
  const waiting = loaded.filter(waits);
  const listed = heldBack(waiting, heldAt);
  const held = waiting.length - listed.length;
  const count = workspace?.waiting ?? waiting.length;
  // The top of the list leaves by the list's own scroll, and on a phone by the page's.
  const top = useWhenSeen((entry) => {
    const away = !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.bottom ?? window.innerHeight);
    setHeldAt((now) => (away ? (now ?? waiting[0]?.created_at ?? null) : null));
  });
  const selected = link.order ?? (link.looking ? null : heldOrder(loaded, selectedId));
  const trouble = link.gone ? "gone" : (link.error ?? missed);
  // Held from the moment it is shown, so what arrives later never takes its place under the person's eyes.
  if (selected && selected.id !== selectedId) {
    setSelected(selected.id);
    if (selectedId) setMissed(trouble);
    // On a phone the sentence about it is under the sheet, which would show another order.
    if (selectedId && trouble) setSheet(false);
  }
  const refused = refusal(me, "approve");

  const choose = (id: string) => {
    setSelected(id);
    setMissed(null);
    setDeclining(null);
    setSent(null);
    answer.reset();
    setSheet(true);
  };
  const move = (step: 1 | -1) => {
    const next = selected && nextWaiting(loaded, selected.id, step);
    if (next) choose(next);
  };
  const advance = (from: string) => {
    const next = nextWaiting(loaded, from, 1) ?? nextWaiting(loaded, from, -1);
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
    // What was said about another order does not belong under this answer.
    setMissed(null);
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

  const answered = (status: Decision["execution_status"]) => state.decisions.filter((order) => order.execution_status === status).length;

  return (
    <PageColumn>
      <PageHeader title={page.name} question={page.question} actions={<ExplainSwitch />} />
      <div ref={content} tabIndex={-1} className="flex flex-col gap-4">
        <div aria-live="polite" className="flex flex-col gap-1 text-dense text-secondary">
          {done ? <p>{done}</p> : null}
          {teach.data ? <p>{learnt(teach.data)}</p> : null}
          {teach.error ? <ErrorNote error={teach.error} /> : null}
          {count > 0 ? (
            <p>
              {count} {count === 1 ? "waits" : "wait"} for you.
            </p>
          ) : null}
          {trouble === "gone" && context ? <p>That {context.words.noun.one} is no longer there.</p> : null}
          {trouble && trouble !== "gone" ? <ErrorNote error={trouble} /> : null}
        </div>
        {insightsError && !insights ? (
          <div className="flex flex-col items-start gap-2">
            <ErrorNote error={insightsError} />
            <Button variant="quiet" onClick={reload}>
              Try again
            </Button>
          </div>
        ) : null}
        {!context || (!selected && (link.looking || older.loading)) ? (
          <Skeleton className="h-band" />
        ) : !selected && (older.hasMore || older.error) ? (
          <ShowOlder older={older} />
        ) : !selected ? (
          <EmptyState
            message={`Nothing waits for you. Among the ${state.decisions.length} newest ${context.words.noun.many}: ${answered("auto_executed")} started a fix alone, ${answered("approved")} approved, ${answered("declined")} declined.`}
            action={
              <Link href={withBusiness("/app/orders", slug)} className="lone-link">
                See all {context.words.noun.many}
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-3">
            {/* As high as the window allows, and it stays while the page beside it goes on. */}
            <div ref={column} className="relative flex min-w-0 flex-col md:sticky md:top-4 md:max-h-search">
              {held > 0 ? (
                <div className="sticky top-2 z-20 flex h-0 items-start justify-center">
                  <NewOnes
                    count={held}
                    noun={context.words.noun}
                    onShow={() => {
                      setHeldAt(null);
                      scroller.current?.firstElementChild?.scrollIntoView({ block: "nearest" });
                    }}
                  />
                </div>
              ) : null}
              <div ref={scroller} data-scrolls className="gutter min-h-0 overflow-y-auto">
                <div ref={top} aria-hidden className="h-px shrink-0" />
                <ul className="flex flex-col">
                  <AnimatePresence initial={false}>
                    {listed.map((order, place) => (
                      <motion.li key={order.id} {...LIST_ITEM} className="border-b last:border-b-0">
                        <InboxItem order={order} context={context} chosen={wide && order.id === selected.id} place={held + place} onChoose={() => choose(order.id)} />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
                <ShowOlder older={older} />
              </div>
            </div>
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
