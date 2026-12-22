"use client";

import { Button } from "@/components/ui/Button";
import { useSampleFeed } from "@/hooks/useSampleFeed";
import { ChartCard } from "../ChartCard";
import { StepPath, type PathStep } from "../StepPath";
import { sampleWords } from "./words";

const STEPS: PathStep[] = [
  { id: "arrives", label: "It arrives", hint: "A new order comes in" },
  { id: "checked", label: "It gets checked", hint: "Is it likely to go wrong?" },
  { id: "priced", label: "Fixes get priced", hint: "What is each one worth?" },
  { id: "approved", label: "You approve", hint: "Then it starts the fix" },
  { id: "learns", label: "It learns", hint: "Was it right?" },
];

const words = (finding: string) =>
  sampleWords(
    finding,
    "Five steps, from left to right.",
    "The step that is happening is lit. Small blocks travel only while orders are being checked.",
    ["Step", "What happens"],
    STEPS.map((step) => [step.label, step.hint]),
  );

export function StepPathSample() {
  // Its orders are only the blocks: nothing to count.
  const feed = useSampleFeed();
  return (
    <div className="flex min-w-0 flex-col gap-4 md:col-span-2">
      <div ref={feed.ref}>
        <ChartCard words={words("What happens to an order that may go wrong")} controls={<Button onClick={feed.toggle} className="self-start">{feed.isStopped ? "Start the orders" : "Stop the orders"}</Button>}>
          {() => <StepPath steps={STEPS} moving={feed.isRunning ? "all" : null} />}
        </ChartCard>
      </div>
      <ChartCard words={words("Hard case: one order waits for your OK")}>{() => <StepPath steps={STEPS} current={3} />}</ChartCard>
      <ChartCard words={words("Hard case: nothing is running")}>{() => <StepPath steps={STEPS} />}</ChartCard>
    </div>
  );
}
