"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Textarea } from "@/components/ui/Textarea";
import type { OwnAiCreate } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { EXAMPLES, listedAnswers } from "@/lib/own-ai/examples";
import { StartExample } from "./StartExample";

const KINDS = [
  { value: "sort", label: "Sort into answers" },
  { value: "write", label: "Write a reply" },
] as const;

interface Props {
  onCreate: (body: OwnAiCreate) => void;
  pending: boolean;
  why: string | null;
  error: string | null;
}

export function StartForm({ onCreate, pending, why, error }: Props) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<OwnAiCreate["kind"]>("sort");
  const [goal, setGoal] = useState("");
  const [answers, setAnswers] = useState("");
  const [isExampleOpen, setExampleOpen] = useState(false);
  const listed = listedAnswers(answers);
  const use = () => {
    const example = EXAMPLES[kind];
    setName(example.name);
    setGoal(example.goal);
    setAnswers(example.answers.join("\n"));
  };
  const missing =
    name.trim().length < 2 ? "Give it a name." : goal.trim().length < 10 ? "Say what it should do, in a sentence." : kind === "sort" && (listed.length < 2 || listed.length > 20) ? "Give 2 to 20 answers to choose from, one a line." : null;
  return (
    <Section title="Start your own" line="One small AI for one job, in your own words.">
      <div className="grid gap-4 lg:grid-cols-5 lg:gap-8">
        <form
          className="flex min-w-0 max-w-prose flex-col items-start gap-4 lg:col-span-3"
          onSubmit={(event) => {
            event.preventDefault();
            // A pending submit button still submits: a second press must not make a second AI.
            if (!pending && !missing && !why) onCreate({ name: name.trim(), kind, goal: goal.trim(), answers: kind === "sort" ? listed : [] });
          }}
        >
          <SegmentedControl label="What kind of job" options={KINDS} value={kind} onChange={setKind} />
          <div className="w-full">
            <Field label="Name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
          </div>
          <label className="flex w-full flex-col gap-1 text-base font-medium">
            What should it do?
            <Textarea rows={2} maxLength={400} value={goal} placeholder="Sort a customer's message into one of these topics." onChange={(event) => setGoal(event.target.value)} />
          </label>
          {kind === "sort" ? (
            <label className="flex w-full flex-col gap-1 text-base font-medium">
              The answers it chooses from, one a line
              <Textarea rows={4} value={answers} onChange={(event) => setAnswers(event.target.value)} />
            </label>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button type="submit" variant="primary" pending={pending} disabled={(why ?? missing) !== null}>
              Create it
            </Button>
            {why ?? missing ? <p className="text-dense text-secondary">{why ?? missing}</p> : null}
          </div>
          {error ? <p role="alert" className="text-dense text-critical">{error}</p> : null}
        </form>
        <div className="flex min-w-0 flex-col items-start gap-2 lg:col-span-2">
          <Button variant="ghost" className="lg:hidden" aria-expanded={isExampleOpen} onClick={() => setExampleOpen(!isExampleOpen)}>
            {isExampleOpen ? "Hide the example" : "Show an example"}
          </Button>
          <div className={cn("w-full", !isExampleOpen && "hidden lg:block")}>
            <StartExample kind={kind} onUse={use} />
          </div>
        </div>
      </div>
    </Section>
  );
}
