"use client";

import type { StripEvent } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { clipBands, fitsBand, minuteTicks, stackDots, utcTime } from "@/lib/layout/lanes";
import { drawWave, EACH_MAX } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { fitLabels, linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const SIZE = 8;
const PAD = 16;
const CHAR = 7;
/** A fixed number of lanes, so the strip is the same height before and after it is measured. */
const LANES = 8;

interface Props {
  events: readonly StripEvent[];
  /** Both in milliseconds since 1970, as the events are. */
  from: number;
  to: number;
  /** Stretches of time worth naming, drawn behind the events. */
  bands?: readonly { from: number; to: number; label: string }[];
  onPick?: (id: string) => void;
}

/** What happened when. Events that would touch stack upward. */
export function EventStrip({ events, from, to, bands = [], onPick }: Props) {
  const inside = events.filter((event) => event.at >= from && event.at <= to).sort((a, b) => a.at - b.at);

  return (
    <Plot>
      {(width, tips) => {
        const x = linear([from, to], [PAD, width - PAD]);
        const { dots, more } = stackDots(inside.map((event) => x(event.at)), SIZE + 2, LANES, 24);
        const base = 16 + LANES * (SIZE + 2);
        const shown = clipBands(bands, from, to);
        const count = shown.length + dots.length + more.length;
        const ticks = width ? minuteTicks(from, to, Math.floor(width / 64)) : [];
        const texts = ticks.map(utcTime);
        const each = count <= EACH_MAX;
        const wave = (at: number) => (each ? drawWave(x(at) / width) : {});
        return (
          <div className="relative text-micro text-muted" style={{ height: base + 36 }}>
            {width ? (
              <>
                <span aria-hidden className="absolute inset-x-0 border-t border-strong" style={{ top: base }} />
                <div className={cn("absolute inset-0", !each && "draw-x")}>
                  {shown.map((band, index) => (
                    <Mark
                      key={`${band.from} ${band.label}`}
                      index={index}
                      count={count}
                      content={{ label: band.label, rows: [{ value: `${utcTime(band.from)} to ${utcTime(band.to)} UTC`, isNote: true }] }}
                      tips={tips}
                      className={cn("absolute top-0 overflow-hidden whitespace-nowrap rounded-sm bg-subtle px-1", each && "draw-pop")}
                      style={{ left: x(band.from), width: x(band.to) - x(band.from), height: base, ...wave(band.from) }}
                    >
                      {fitsBand(band.label, x(band.to) - x(band.from)) ? band.label : null}
                    </Mark>
                  ))}
                  {dots.map(({ index, lane }, at) => {
                    const event = inside[index];
                    return (
                      <Mark
                        key={event.id}
                        index={shown.length + at}
                        count={count}
                        content={{ label: event.label, rows: [{ value: `${utcTime(event.at)} UTC`, color: event.color }] }}
                        tips={tips}
                        onPick={onPick && (() => onPick(event.id))}
                        isInk
                        className={cn("absolute -translate-x-1/2 rounded-full after:absolute after:-inset-px", each && "draw-pop move")}
                        style={{ left: x(event.at), top: base - (lane + 1) * (SIZE + 2), width: SIZE, height: SIZE, background: cssVar(event.color), ...wave(event.at) }}
                      />
                    );
                  })}
                  {more.map((group, at) => {
                    const first = inside[group[0]];
                    return (
                      <Mark
                        key={first.id}
                        index={shown.length + dots.length + at}
                        count={count}
                        content={{ label: `${group.length} more events`, rows: group.slice(0, 6).map((i) => ({ label: inside[i].label, value: `${utcTime(inside[i].at)} UTC`, color: inside[i].color })) }}
                        tips={tips}
                        onPick={onPick && (() => onPick(first.id))}
                        className={cn("absolute -translate-x-1/2 whitespace-nowrap rounded-sm font-medium text-primary after:absolute after:-inset-0.5", each && "draw-pop")}
                        style={{ left: x(first.at), top: base - LANES * (SIZE + 2) - 6, ...wave(first.at) }}
                      >
                        +{group.length}
                      </Mark>
                    );
                  })}
                </div>
                {fitLabels(ticks.map(x), texts.map((text) => text.length * CHAR), 0, width).map(({ index, at }) => (
                  <span key={ticks[index]} aria-hidden className="absolute -translate-x-1/2" style={{ left: at, top: base + 4 }}>
                    {texts[index]}
                  </span>
                ))}
                <span aria-hidden className="absolute bottom-0 right-0">
                  UTC
                </span>
              </>
            ) : null}
          </div>
        );
      }}
    </Plot>
  );
}
