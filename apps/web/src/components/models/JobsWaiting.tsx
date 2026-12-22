import { ChartCard } from "@/components/charts/ChartCard";
import { Button } from "@/components/ui/Button";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import { JOBS } from "./Overview";

/** The job cards that are coming, with their heading and their button's place. */
export function JobsWaiting({ columns }: { columns: 2 | 3 }) {
  return (
    <Section {...JOBS}>
      <CardRow columns={columns}>
        {Array.from({ length: columns }, (_, index) => (
          <ChartCard
            key={index}
            height={160}
            waiting={{ kind: "rows" }}
            words={{ finding: "", shows: "Who does this job, and how well.", howToRead: "", source: "", table: { head: [], rows: [] } }}
            controls={<Button className="invisible self-start">Open this job</Button>}
          >
            {() => null}
          </ChartCard>
        ))}
      </CardRow>
    </Section>
  );
}
