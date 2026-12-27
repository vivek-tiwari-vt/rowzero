"use client";

import { Button, ButtonLink } from "@/components/ui/Button";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { OwnActions } from "@/hooks/useOwnAi";
import type { Me, OwnAiOut, OwnModelOut, WorkflowRun } from "@/lib/api/types";
import { ownModelDownloadUrl } from "@/lib/api/url";
import { money } from "@/lib/own-ai/cost";
import { blockedBy, sourceNote } from "@/lib/own-ai/licence";
import { hourPrice, isOpenable, shownModel, type Main } from "@/lib/own-ai/state";
import { WAYS } from "@/lib/own-ai/words";
import { refusal } from "@/lib/roles";
import { KeyDialog } from "./KeyDialog";
import { Step } from "./Step";

interface Props {
  own: OwnAiOut;
  run: WorkflowRun | null;
  actions: OwnActions;
  me: Me | null;
  /** The page's one main thing to press. */
  isPrimary: Main | null;
  canChange: boolean;
  /** The run asks at the top of the page whether to open it, so it is not asked here too. */
  isAsked: boolean;
}

export function OpenStep({ own, run, actions, me, isPrimary: main, canChange, isAsked }: Props) {
  const { open, sleep, wake } = actions;
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  const live = own.models.find((model) => model.id === own.live_id);
  const shown = shownModel(own, run);
  const offer = shown && isOpenable(shown) ? shown : null;
  const model = live ?? offer;
  const others = own.models.filter((one) => one !== model && isOpenable(one));
  const sorters = canChange && me?.can.includes("train_models") ? own.models.filter((one) => one.can_download) : [];
  const forbidden = canChange ? blockedBy(own.credits) : undefined;
  const failed = open.error ?? sleep.error ?? wake.error;
  const whyOpen = (one: OwnModelOut) => refusal(me, one.way === "trained" ? "spend_money" : "train_models");
  const why = model ? whyOpen(model) : null;
  /** A trained model has a machine of its own, so every button that starts it says what an hour costs. */
  const price = (one: OwnModelOut) => {
    if (one.way !== "trained") return "";
    const hourly = hourPrice(run, one.id);
    return hourly === null ? ", paid by the hour" : `, about ${money(hourly)} an hour`;
  };
  const isAsleep = live?.way === "trained" && own.awake === "asleep";
  const answer = live ? `It is open at /ai/${own.slug}. ${own.asked} asked, ${own.thumbs_up} thumbs up, ${own.thumbs_down} down.` : offer ? "Nobody yet. It can be opened." : "Nobody: no model has passed the referee.";
  const press = (action: () => Promise<unknown>, removesButton = true) => {
    if (removesButton) focusSoon();
    void action();
  };

  return (
    <Step title="Who may use it?" answer={answer} isDone={false}>
      {model ? (
        <div ref={box} tabIndex={-1} className="flex flex-col items-start gap-3">
          {!canChange ? <p className="text-dense text-secondary">Thumbs on a ready-made AI are counted. Its questions are not kept.</p> : null}
          {forbidden ? <p className="text-base text-warn">{sourceNote(forbidden.licence)} Remove those examples and train again.</p> : null}
          {live ? (
            <ButtonLink href={`/ai/${own.slug}`}>Open its page</ButtonLink>
          ) : (
            <p className="max-w-prose text-base text-secondary">Opening gives it a page where anyone with the address can ask it, and an access key for programs.</p>
          )}
          {canChange && !(isAsked && !live) ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant={!live && main === "open" ? "primary" : "quiet"} pending={open.pending} disabled={why !== null || forbidden !== undefined || isAsleep} onClick={() => press(() => open.run(model.id), false)}>
                {live ? "Get a new access key" : `Open it to users${price(model)}`}
              </Button>
              {isAsleep ? (
                <Button variant={main === "wake" ? "primary" : "quiet"} pending={wake.pending} disabled={why !== null} onClick={() => press(wake.run)}>
                  {`Wake it${price(live!)}`}
                </Button>
              ) : null}
              {live?.way === "trained" && !isAsleep ? (
                <Button variant="outline-warn" pending={sleep.pending} disabled={refusal(me, "train_models") !== null} onClick={() => press(sleep.run)}>
                  Put it to sleep
                </Button>
              ) : null}
            </div>
          ) : null}
          {canChange && live ? <p className="text-dense text-secondary">{isAsleep ? "Wake it first: a new key would start its machine." : "A new key replaces the old one, which stops working."}</p> : null}
          {canChange && why ? <p className="text-dense text-secondary">{why}</p> : null}
          {canChange && others.length ? (
            <ul className="flex w-full flex-col">
              {others.map((other) => (
                <li key={other.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-b-0">
                  <span className="num min-w-0 text-dense">
                    <span className="font-medium">
                      {WAYS[other.way].name}, try {other.number}
                    </span>
                    {other.exam ? `: ${Math.round(other.exam.after)} out of 100` : null}
                  </span>
                  <Button variant="quiet" pending={open.pending} disabled={whyOpen(other) !== null || forbidden !== undefined} onClick={() => press(() => open.run(other.id))}>
                    {`${live ? "Open this one instead" : "Open this one"}${price(other)}`}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {canChange
            ? own.models.map((one) =>
                one.error && one.status !== "failed" && one.id !== own.live_id ? (
                  <p role="alert" key={one.id} className="text-dense text-critical">
                    {WAYS[one.way].name}, try {one.number} did not open: {one.error}
                  </p>
                ) : null,
              )
            : null}
          {failed ? <p role="alert" className="text-dense text-critical">{failed.detail}</p> : null}
          <KeyDialog slug={own.slug} accessKey={open.data?.access_key ?? null} isWaiting={open.data !== null && open.data.modelId !== own.live_id} onClose={open.reset} />
        </div>
      ) : null}
      {sorters.length ? (
        <div className="flex max-w-prose flex-col items-start gap-1">
          <p id="sorter-download-note" className="text-dense text-secondary">
            Keep the ZIP private. Its vocabulary contains words from your training examples. Unzip it and open README.md to see how to run the sorter with Python.
          </p>
          {sorters.map((sorter) => (
            <a key={sorter.id} className="lone-link underline" href={ownModelDownloadUrl(sorter.id)} download aria-describedby="sorter-download-note">
              Download sorter (ZIP), try {sorter.number}
            </a>
          ))}
        </div>
      ) : null}
    </Step>
  );
}
