import type { ChartWords } from "@/lib/charts";

export function Explanation({ words }: { words: ChartWords }) {
  return (
    <dl className="flex flex-col gap-2 pt-2 text-dense">
      <div>
        <dt className="font-medium">How to read it</dt>
        <dd className="text-secondary">{words.howToRead}</dd>
      </div>
      <div>
        <dt className="font-medium">Where the numbers come from</dt>
        <dd className="text-secondary">{words.source}</dd>
      </div>
    </dl>
  );
}
