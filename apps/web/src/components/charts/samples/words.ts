import type { ChartWords } from "@/lib/charts";

/** Words for the kit page. Real screens compute their findings in src/lib/findings. */
export const sampleWords = (finding: string, shows: string, howToRead: string, head: string[], rows: ChartWords["table"]["rows"]): ChartWords => ({
  finding,
  shows,
  howToRead,
  source: "Made-up sample data, written for the chart kit. No real orders.",
  table: { head, rows },
});
