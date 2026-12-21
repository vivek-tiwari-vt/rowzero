"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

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

/** A drop area that is also a real file input: the input is the first tab stop and the label is its visible face. */
export function FileDrop({ accept, onFile, label, children, disabled, pending }: Props) {
  const id = useId();
  const [over, setOver] = useState(false);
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
          "flex flex-col items-start justify-center gap-1 rounded-lg border border-dashed p-6 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
          over ? "border-accent bg-subtle" : "border-strong",
          blocked ? "cursor-not-allowed" : "cursor-pointer hover:bg-subtle",
        )}
      >
        <span className="text-title font-medium text-primary">{label}</span>
        {children}
      </label>
    </div>
  );
}
