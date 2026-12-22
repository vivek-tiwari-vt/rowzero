import { cssVar } from "@/lib/palette";
import { UNUSUAL_WORDS, unusualLevel } from "@/lib/orders/unusual";

/** Five small steps, filled to the level. Two steps or fewer stay muted. */
export function UnusualSteps({ score, threshold }: { score: number; threshold: number }) {
  const level = unusualLevel(score, threshold);
  const word = UNUSUAL_WORDS[level - 1]!;
  return (
    <span role="img" aria-label={word} title={word} className="inline-flex items-end gap-0.5">
      {UNUSUAL_WORDS.map((step, index) => (
        <span key={step} className="w-1 rounded-sm" style={{ height: 6 + index * 2, background: index < level ? (level <= 2 ? "var(--series-none)" : cssVar(`cool-${index + 3}`)) : "var(--bg-subtle)" }} />
      ))}
    </span>
  );
}
