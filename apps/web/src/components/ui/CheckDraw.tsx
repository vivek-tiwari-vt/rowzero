/** The approve confirmation in the safe colour. It draws itself only when `animated`; otherwise it is static. */
export function CheckDraw({ animated = true }: { animated?: boolean }) {
  return (
    <svg className={animated ? "check-draw text-safe" : "text-safe"} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
