import { cn } from "@/lib/cn";

/** The drawn box of a checkbox. It stands right after an `input` with `peer sr-only`, which it takes its focus and hover from. */
export function Tick({ checked, mixed = false, disabled }: { checked: boolean; mixed?: boolean; disabled?: boolean }) {
  return (
    <span
      className={cn(
        "press inline-flex size-4 shrink-0 items-center justify-center rounded-sm border peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
        checked || mixed ? "border-accent bg-accent text-accent-contrast" : "border-control bg-panel peer-enabled:peer-hover:border-muted",
        disabled && "opacity-50",
      )}
    >
      {mixed ? (
        <span className="h-0.5 w-2 bg-accent-contrast" />
      ) : checked ? (
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </span>
  );
}
