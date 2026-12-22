"use client";

import { Dithering } from "@paper-design/shaders-react";
import { useReducedMotion } from "motion/react";
import { useId, useState, type ReactNode } from "react";
import { useCssColors } from "@/hooks/useCssColors";
import { cn } from "@/lib/cn";

const REST_SPEED = 0.15;
const OVER_SPEED = 0.8;

interface Props {
  accept: string;
  onFile: (file: File) => void;
  /** The main line, e.g. "Drop a file here or choose one". */
  label: string;
  /** Secondary lines: what is accepted, or what is happening. */
  children?: ReactNode;
  disabled?: boolean;
  pending?: boolean;
}

/** The drop field: a slow dithered field (Paper Shaders) behind the prompt, quicker and in the Nebius hue while a file is over it. The prompt sits on a solid panel so its text keeps its contrast. */
export function FileDrop({ accept, onFile, label, children, disabled, pending }: Props) {
  const id = useId();
  const [over, setOver] = useState(false);
  const reduced = useReducedMotion();
  const colors = useCssColors(["bg-panel", "accent", "accent-nebius"]);
  const blocked = disabled || pending;
  const take = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFile(file);
  };
  return (
    <div>
      <input
        id={id}
        type="file"
        accept={accept}
        disabled={blocked}
        className="peer sr-only"
        onChange={(event) => {
          take(event.target.files);
          event.target.value = "";
        }}
      />
      <label
        htmlFor={id}
        aria-busy={pending || undefined}
        onDragOver={(event) => {
          if (blocked) return;
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!blocked) take(event.dataTransfer.files);
        }}
        className={cn(
          "relative flex h-band items-center justify-center overflow-hidden rounded-lg border border-dashed bg-panel p-4 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
          over ? "border-accent" : "border-strong",
          blocked ? "cursor-not-allowed" : "cursor-pointer",
        )}
      >
        {colors ? (
          <span aria-hidden className={cn("pointer-events-none absolute inset-0 transition-opacity", over ? "opacity-60" : "opacity-10")}>
            <Dithering
              width="100%"
              height="100%"
              shape="simplex"
              type="4x4"
              size={3}
              scale={0.8}
              colorBack={colors[0]}
              colorFront={over ? colors[2] : colors[1]}
              speed={reduced ? 0 : over ? OVER_SPEED : REST_SPEED}
            />
          </span>
        ) : null}
        <span className="relative flex max-w-prose flex-col items-center gap-1 rounded-md border bg-panel p-4 text-center">
          <span className="text-title font-semibold text-primary">{label}</span>
          {children}
        </span>
      </label>
    </div>
  );
}
