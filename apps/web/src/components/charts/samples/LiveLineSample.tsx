"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useSampleFeed } from "@/hooks/useSampleFeed";
import { CHART_HEIGHT } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { SHOWN, type LivePoint } from "@/lib/liveLine";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { LiveLine } from "../LiveLine";
import { sampleWords } from "./words";

/** The same every time: about one order in three puts something at stake. */
const STEPS = [0, 268, 0, 0, 91.5, 0, 412, 0, 0, 0, 1284, 0, 37, 0, 0, 560];

const upTo = (count: number): LivePoint[] => {
  let total = 0;
  return Array.from({ length: count }, (_, index) => ({
    id: `${index}`,
    label: `Order ${index + 1}`,
    at: `14:${String(5 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}`,
    total: (total += STEPS[index % STEPS.length]),
  }));
};

const words = (finding: string, points: readonly LivePoint[]) =>
  sampleWords(
    finding,
    "The total at stake so far, one step for each order.",
    "Each step from left to right is one order, in the order they came; the dot is the newest. The line goes up when an order may go wrong, by the money it puts at stake, and stays level when it is fine. Times are UTC.",
    ["Order", "Total so far"],
    points.slice(-SHOWN).map((point) => [point.label, formatAs("usd", point.total)]),
  );

function Sample({ finding, start, isFed = false }: { finding: string; start: number; isFed?: boolean }) {
  const [count, setCount] = useState(start);
  const feed = useSampleFeed(isFed ? () => setCount((now) => now + 1) : undefined);
  const points = upTo(count);
  return (
    <div ref={feed.ref} className="min-w-0">
      <ChartCard
        words={words(finding, points)}
        controls={
          <div className="flex flex-wrap gap-2">
            {/* Under reduced motion no feed runs. By CSS, so the server's page is the same. */}
            {isFed ? (
              <Button onClick={feed.toggle} className="motion-reduce:hidden">
                {feed.isStopped ? "Start the feed" : "Stop the feed"}
              </Button>
            ) : null}
            <Button onClick={() => setCount(count + 1)}>One order</Button>
            <Button onClick={() => setCount(count + 5)}>Five at once</Button>
            <Button onClick={() => setCount(0)}>Start again</Button>
          </div>
        }
        empty={count ? null : "The line starts with the first order that comes in."}
      >
        {(size) => <LiveLine points={points} format="usd" names={{ total: "At stake so far", step: "This order" }} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
      </ChartCard>
    </div>
  );
}

export function LiveLineSample() {
  return (
    <>
      <Sample finding="Money at stake grows with each order that may go wrong" start={90} isFed />
      <Sample finding="Hard case: the first order" start={1} />
    </>
  );
}
