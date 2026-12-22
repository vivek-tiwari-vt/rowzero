"use client";

import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Switch } from "@/components/ui/Switch";
import type { AutomationRule } from "@/lib/api/types";
import { ruleSentence } from "@/lib/automations/rules";
import { cn } from "@/lib/cn";
import type { IndustryWords } from "@/lib/labels";
import { REORDER } from "@/lib/motion";

interface Props {
  rule: AutomationRule;
  place: number;
  count: number;
  words: IndustryWords;
  disabled: boolean;
  /** A change is being saved: presses are ignored, and the pressed button keeps the keyboard's place. */
  busy: boolean;
  onDrop: () => void;
  onMove: (by: number) => void;
  onEnable: (on: boolean) => void;
  onChange: () => void;
  onRemove: () => void;
}

export function RuleRow({ rule, place, count, words, disabled, busy, onDrop, onMove, onEnable, onChange, onRemove }: Props) {
  const drag = useDragControls();
  const sentence = ruleSentence(words, rule);
  // aria-disabled, not disabled, for what comes and goes while someone is using it.
  const unless = (off: boolean, press: () => void) => ({ "aria-disabled": off || undefined, onClick: off ? undefined : press, className: "aria-disabled:cursor-not-allowed aria-disabled:text-muted" });
  return (
    <Reorder.Item value={rule.id} dragListener={false} dragControls={drag} onDragEnd={onDrop} transition={REORDER} className="relative flex items-start gap-2 border-t bg-canvas py-3 first:border-t-0">
      {/* The keyboard moves a rule with the two buttons; the handle is for a pointer. */}
      <span aria-hidden className={cn("flex h-control w-6 shrink-0 touch-none items-center justify-center text-muted", disabled ? "invisible" : "cursor-grab")} onPointerDown={(event) => !disabled && !busy && drag.start(event)}>
        <Icon as={GripVertical} />
      </span>
      <span className="num flex h-control shrink-0 items-center text-muted">{place + 1}.</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
        <p className={cn("break-words text-base", rule.is_enabled ? "text-primary" : "text-muted")}>{sentence}</p>
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="num mr-2 text-dense text-muted">Decided {rule.matched} {rule.matched === 1 ? words.noun.one : words.noun.many}</span>
          <Switch checked={rule.is_enabled} onChange={(on) => !busy && onEnable(on)} disabled={disabled} label={`Rule ${place + 1} is on`} />
          <Button disabled={disabled} {...unless(busy, onChange)}>
            Change
          </Button>
          <Button variant="danger" disabled={disabled} {...unless(busy, onRemove)}>
            Remove
          </Button>
          <Button icon={ArrowUp} aria-label={`Move up rule ${place + 1}`} title="Move up" disabled={disabled} {...unless(busy || place === 0, () => onMove(-1))} />
          <Button icon={ArrowDown} aria-label={`Move down rule ${place + 1}`} title="Move down" disabled={disabled} {...unless(busy || place === count - 1, () => onMove(1))} />
        </div>
      </div>
    </Reorder.Item>
  );
}
