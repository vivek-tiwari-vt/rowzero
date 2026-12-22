import { Section } from "@/components/ui/Section";
import type { DataVersion } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { CleanedFinding } from "./CleanedFinding";

/** Each finding of the checks, with a few of the rows it found. */
export function Cleaned({ version, words, classes, column }: { version: DataVersion; words: IndustryWords; classes: readonly string[]; column: string | null }) {
  const found = version.findings.filter((finding) => finding.rows > 0);
  return (
    <Section title="What was cleaned" line={`The checks over version ${version.number}.`}>
      {found.length ? (
        <ul className="flex flex-col">
          {found.map((finding) => (
            <CleanedFinding key={finding.check} finding={finding} words={words} classes={classes} column={column} />
          ))}
        </ul>
      ) : (
        <p className="text-base text-secondary">The checks found nothing wrong.</p>
      )}
    </Section>
  );
}
