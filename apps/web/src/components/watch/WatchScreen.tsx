"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { StepPath } from "@/components/charts/StepPath";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { LoadError } from "@/components/ui/LoadError";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useShowcase, useShowcaseContext } from "@/hooks/useFront";
import { useAskedOrder, useHeldOrder, useNextOrders, useReplayFailure, useStable } from "@/hooks/useWatch";
import { useWorkspaceStream } from "@/hooks/useWorkspaceStream";
import type { Decision } from "@/lib/api/types";
import { STEPS } from "@/lib/site";
import { isReady, watchPhase } from "@/lib/watch";
import { Story } from "./Story";
import { WatchBand } from "./WatchBand";

const SLUG = "fintech_checkout";

export function WatchScreen() {
  const router = useRouter();
  const [asked] = useState(useSearchParams().get("order"));
  const showcase = useShowcase(SLUG);
  const detail = showcase.data?.detail ?? null;
  const { failure, onSignal, clearFailure } = useReplayFailure();
  const feed = useWorkspaceStream(SLUG, detail?.recent_decisions, detail?.kpis, onSignal);
  const older = useAskedOrder(asked, SLUG, feed.keep);
  const { decisions, others, stream: status } = feed.state;
  const stream = { decisions, others, status, start: feed.start, pause: feed.pause, failure, clearFailure };
  const ready = isReady(detail ? detail.recent_decisions.length : null, decisions.length, status?.position);
  const held = useHeldOrder(stream, asked, ready);
  const batch = useNextOrders(stream, 20);
  const context = useShowcaseContext(SLUG, showcase.data);
  const [top, focusSoon] = useFocusSoon<HTMLDivElement>();
  const [isAsking, setIsAsking] = useState(false);

  const follow = useStable((id: string) => {
    held.follow(id);
    router.replace(`/watch?order=${id}`, { scroll: false });
    focusSoon();
    top.current?.scrollIntoView({ block: "start" });
  });
  const another = useStable(() => {
    held.follow(null);
    router.replace("/watch");
    focusSoon();
  });
  const answered = useStable((order: Decision) => {
    feed.replaceDecision(order);
    router.replace(`/watch?order=${order.id}`, { scroll: false });
  });

  // The page keeps its name and its path when the API is down (docs/03 7).
  if (showcase.error && !showcase.data)
    return (
      <>
        <WatchBand>
          <StepPath steps={STEPS} onRail slim />
        </WatchBand>
        <div className="-mt-12">
          <LoadError error={showcase.error} onRetry={showcase.reload} />
        </div>
      </>
    );

  const { order } = held;
  const isAsked = held.id !== null && held.id === asked;
  // 404 and 422 mean there is no such order; anything else may work on a second try.
  const askFailed = isAsked && older.error && older.error.status !== 404 && older.error.status !== 422 ? older.error : null;
  const phase = watchPhase({
    hasOrder: order !== null && context !== null,
    heldId: held.id,
    isLooking: isAsked && older.isPending,
    hasAskFailed: askFailed !== null,
    isLoaded: ready && status !== null && context !== null,
    isOver: held.isOver,
    isStopped: held.isStopped,
  });

  const problem = feed.control.error ? <ErrorNote error={feed.control.error} /> : null;
  const story = phase === "order" && context && detail && order;

  return (
    <>
      {story ? (
        <Story key={order.id} order={order} context={context} batch={batch} mode={detail.policy.execution_mode} isLive={status?.running ?? false} onAnswered={answered} onFollow={follow} onAnother={another} topRef={top} />
      ) : (
        <WatchBand>
          <StepPath steps={STEPS} onRail slim />
        </WatchBand>
      )}
      <div ref={story ? undefined : top} tabIndex={-1} className="-mt-12 flex flex-col gap-4">
        {problem}
        {story ? null : phase === "askFailed" && askFailed ? (
          <LoadError error={askFailed} onRetry={older.reload} />
        ) : phase === "gone" ? (
          <EmptyState
            message="This order is no longer here."
            action={
              <Button variant="primary" onClick={another}>
                Watch another one
              </Button>
            }
          />
        ) : phase === "over" ? (
          <EmptyState
            message="Every order of the replay has been handled."
            action={
              <Button variant="primary" onClick={() => setIsAsking(true)}>
                Start the orders again
              </Button>
            }
          />
        ) : phase === "stopped" ? (
          <EmptyState
            message={failure ? `The replay stopped. ${failure}` : "The replay is stopped, and no order waits for an answer."}
            action={
              <Button variant="primary" onClick={held.retry}>
                Try again
              </Button>
            }
          />
        ) : (
          <div role="status" className="flex flex-col gap-4">
            <p className="text-base text-secondary">
              {phase === "looking" ? "Loading that order." : phase === "loading" ? "Loading the demo shop." : "Waiting for an order that needs your answer. This takes a few seconds."}
            </p>
            <Skeleton className="h-toolbar" />
            <Skeleton className="h-toolbar" />
          </div>
        )}
        <Modal open={isAsking} onClose={() => setIsAsking(false)} title="Start the orders again?">
          <p className="text-base">The shared demo shop goes back to its first order, for everyone. Only the orders added since the demo was set up are removed.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => {
                setIsAsking(false);
                held.follow(null);
                void feed.reset();
              }}
            >
              Clear and start again
            </Button>
            <Button variant="quiet" onClick={() => setIsAsking(false)}>
              Cancel
            </Button>
          </div>
        </Modal>
      </div>
    </>
  );
}
